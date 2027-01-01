import { randomUUID } from 'node:crypto';
import fs from 'node:fs';

import type {
  BrowserPlatform,
  Browser as SupportedBrowser,
} from '@puppeteer/browsers';
import type {
  Browser,
  BrowserContext,
  LaunchOptions,
  Page,
} from 'puppeteer-core';
import upath from 'upath';

import type { ResolvedTaskConfig } from './config/resolve.js';
import type { BrowserType } from './config/schema.js';
import { Logger } from './logger.js';
import { importNodeModule } from './node-modules.js';
import {
  detectBrowserPlatform,
  getCacheDir,
  getDefaultBrowserTag,
  isInContainer,
  isRunningOnWSL,
  registerCleanupHandler,
  toError,
  useTmpDirectory,
} from './util.js';

/* oxlint-disable typescript/no-unsafe-type-assertion */
const browserEnumMap = {
  chrome: 'chrome' as SupportedBrowser.CHROME,
  chromium: 'chromium' as SupportedBrowser.CHROMIUM,
  firefox: 'firefox' as SupportedBrowser.FIREFOX,
} as const satisfies {
  [key in BrowserType]: SupportedBrowser;
};
/* oxlint-enable typescript/no-unsafe-type-assertion */

function getAbortReason(signal: AbortSignal): Error {
  try {
    signal.throwIfAborted();
  } catch (err) {
    return err instanceof Error ? err : new Error(String(err), { cause: err });
  }
  return toError(signal.reason);
}

async function closeBrowserAfterError(closeBrowser: () => Promise<void>) {
  try {
    await closeBrowser();
  } catch (error) {
    Logger.debug('Failed to close browser', error);
  }
}

export async function runBrowserOperationWithAbort<T>({
  signal,
  closeBrowser,
  operation,
  closeOnError = false,
}: {
  signal?: AbortSignal;
  closeBrowser: () => Promise<void>;
  operation: () => Promise<T>;
  closeOnError?: boolean;
}): Promise<T> {
  let abortClosePromise: Promise<void> | undefined;
  let removeAbortListener: (() => void) | undefined;
  try {
    if (!signal) {
      return await operation();
    }
    signal.throwIfAborted();
    const abortPromise = new Promise<never>((_, reject) => {
      const handleAbort = () => {
        abortClosePromise = closeBrowserAfterError(closeBrowser);
        void abortClosePromise.then(() => reject(getAbortReason(signal)));
      };
      signal.addEventListener('abort', handleAbort, { once: true });
      removeAbortListener = () => {
        signal.removeEventListener('abort', handleAbort);
      };
    });

    const result = await Promise.race([operation(), abortPromise]);
    signal.throwIfAborted();
    return result;
  } catch (error) {
    if (signal?.aborted) {
      await (abortClosePromise ?? closeBrowserAfterError(closeBrowser));
      throw getAbortReason(signal);
    }
    if (closeOnError) {
      await closeBrowserAfterError(closeBrowser);
    }
    throw error;
  } finally {
    removeAbortListener?.();
  }
}

async function launchBrowser({
  browserType,
  executablePath,
  proxy,
  headless,
  noSandbox,
  disableDevShmUsage,
  ignoreHttpsErrors,
  timeout,
}: {
  browserType: BrowserType;
  executablePath: string;
  proxy:
    | {
        server: string;
        bypass: string | undefined;
        username: string | undefined;
        password: string | undefined;
      }
    | undefined;
  headless: boolean;
  noSandbox: boolean;
  disableDevShmUsage: boolean;
  ignoreHttpsErrors: boolean;
  timeout: number;
}): Promise<{
  browser: Browser;
  browserContext: BrowserContext;
  closeBrowser: () => Promise<void>;
}> {
  const puppeteer = await importNodeModule('puppeteer-core');

  const args: string[] = [];
  // https://github.com/microsoft/playwright/blob/35709546cd4210b7744943ceb22b92c1b126d48d/packages/playwright-core/src/server/chromium/chromium.ts
  if (browserType === 'chrome' || browserType === 'chromium') {
    args.push(
      '--disable-field-trial-config',
      '--disable-back-forward-cache',
      '--disable-component-update',
      '--no-default-browser-check',
      '--disable-features=AcceptCHFrame,AvoidUnnecessaryBeforeUnloadCheckSync,DestroyProfileOnBrowserClose,DialMediaRouteProvider,GlobalMediaControls,HttpsUpgrades,LensOverlay,MediaRouter,PaintHolding,ThirdPartyStoragePartitioning,Translate,AutoDeElevate,RenderDocument',
      '--enable-features=CDPScreenshotNewSurface',
      '--no-service-autorun',
      '--unsafely-disable-devtools-self-xss-warnings',
      '--edge-skip-compat-layer-relaunch',
    );

    if (process.platform === 'darwin' || process.platform === 'linux') {
      args.push('--enable-unsafe-swiftshader');
    }
    if (noSandbox) {
      args.push('--no-sandbox');
    }
    if (headless) {
      args.push(
        '--hide-scrollbars',
        '--mute-audio',
        '--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4',
      );
    }
    if (proxy?.server) {
      const proxyURL = new URL(proxy.server);
      const isSocks = proxyURL.protocol === 'socks5:';
      if (isSocks) {
        args.push(
          `--host-resolver-rules="MAP * ~NOTFOUND , EXCLUDE ${proxyURL.hostname}"`,
        );
      }
      args.push(`--proxy-server=${proxy.server}`);
      // Remove Chromium's implicit loopback bypass, while allowing explicit
      // bypass rules to override it. Chromium evaluates the last match first.
      const proxyBypassRules = ['<-loopback>'];
      if (proxy.bypass) {
        proxyBypassRules.push(
          ...proxy.bypass
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
            .map((t) => (t.startsWith('.') ? '*' + t : t)),
        );
      }
      args.push(`--proxy-bypass-list=${proxyBypassRules.join(';')}`);
    }
    // #579: disable web security to allow cross-origin requests
    args.push('--disable-web-security');
    if (disableDevShmUsage) {
      args.push('--disable-dev-shm-usage');
    }
    // #357: Set devicePixelRatio=1 otherwise it causes layout issues in HiDPI displays
    if (headless) {
      args.push('--force-device-scale-factor=1');
    }
    // #565: Add --disable-gpu option when running on WSL
    if (isRunningOnWSL()) {
      args.push('--disable-gpu');
    }
    // set Chromium language to English to avoid locale-dependent issues
    args.push('--lang=en');
    // #987: On macOS, the UI locale (which selects the default fonts) follows
    // AppleLanguages, not --lang. New headless mode follows it too, so this is
    // needed for both preview and build to render with the same default fonts.
    if (process.platform === 'darwin') {
      args.push('-AppleLanguages', '(en)');
    }
    args.push('--no-startup-window');
  }
  // TODO: Investigate appropriate settings on Firefox
  const extraPrefsFirefox =
    browserType === 'firefox'
      ? {
          // Firefox's Local Network Access holds requests from a public
          // origin (e.g. a remote viewer such as https://vivliostyle.org/viewer/)
          // to localhost until the user answers a permission prompt, which
          // never happens under automation, so the build hangs.
          'network.lna.blocking': false,
        }
      : undefined;

  const launchOptions = {
    executablePath,
    args,
    extraPrefsFirefox,
    browser: browserType === 'chromium' ? 'chrome' : browserType,
    headless,
    acceptInsecureCerts: ignoreHttpsErrors,
    waitForInitialPage: false,
    timeout,
    protocolTimeout: timeout,
  } satisfies LaunchOptions;
  Logger.debug('launchOptions %O', launchOptions);
  // #416: set Chromium language to English to avoid locale-dependent issues
  const env: NodeJS.ProcessEnv = { ...process.env, LANG: 'en.UTF-8' };
  // Browsers store transient data that never affects rendering (crash dumps,
  // profiles.ini) under HOME (chrome_paths_linux.cc, nsXREDirProvider.cpp). A
  // container UID with no /etc/passwd entry (e.g. `docker run --user`)
  // gets the unwritable HOME `/`, so the browser cannot launch (see #835).
  if (process.platform === 'linux' && !isWritableDir(env.HOME)) {
    [env.HOME] = await useTmpDirectory();
  }
  const browserLaunch = puppeteer.launch({
    ...launchOptions,
    env,
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
  });
  let closeBrowserPromise: Promise<void> | undefined;
  const closeBrowser = () =>
    (closeBrowserPromise ??= browserLaunch.then((browser) => browser.close()));
  registerCleanupHandler('Closing browser', closeBrowser);
  const browser = await browserLaunch;
  const [browserContext] = browser.browserContexts();
  return { browser, browserContext, closeBrowser };
}

function isWritableDir(dir: string | undefined): boolean {
  if (!dir) {
    return false;
  }
  try {
    if (!fs.statSync(dir).isDirectory()) {
      return false;
    }
    fs.accessSync(dir, fs.constants.W_OK | fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function getPuppeteerCacheDir() {
  if (isInContainer()) {
    return '/opt/puppeteer';
  }
  return upath.join(getCacheDir(), 'browsers');
}

interface BuildIdsCache {
  buildIds: Record<string, Record<string, string>>;
}

async function resolveBuildId({
  type,
  tag,
  browsers,
}: Pick<ResolvedTaskConfig['browser'], 'type' | 'tag'> & {
  browsers: typeof import('@puppeteer/browsers');
}): Promise<string> {
  const platform = detectBrowserPlatform();
  if (!platform) {
    throw new Error('The current platform is not supported.');
  }

  const cacheFilename = upath.join(getPuppeteerCacheDir(), 'build-ids.json');
  const readCache = (): BuildIdsCache => {
    try {
      // oxlint-disable-next-line typescript/no-unsafe-return -- locally written build-id cache; malformed contents are caught and rebuilt below
      return JSON.parse(fs.readFileSync(cacheFilename, 'utf-8'));
    } catch {
      return { buildIds: {} };
    }
  };

  let buildId: string;
  try {
    buildId = await browsers.resolveBuildId(
      browserEnumMap[type],
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      platform as BrowserPlatform,
      tag,
    );
  } catch (error) {
    const thrownError = toError(error);
    // Non-exact-pin tags query the browser registry and can fail here on
    // network errors; fall back to the build ID cached on a previous run.
    // An invalid tag has no entry and falls through to fail at download.
    const cached = readCache().buildIds[type]?.[tag];
    if (!cached) {
      throw error;
    }
    Logger.logWarn(
      `Failed to resolve ${type}@${tag} from the browser registry; using the cached build ID ${cached}.\n${thrownError}`,
    );
    return cached;
  }

  // Persist for offline fallback; a write failure must not break the build.
  const cacheData = readCache();
  (cacheData.buildIds[type] ??= {})[tag] = buildId;
  try {
    fs.mkdirSync(upath.dirname(cacheFilename), { recursive: true });
    fs.writeFileSync(cacheFilename, JSON.stringify(cacheData));
  } catch (error) {
    const thrownError = toError(error);
    Logger.logWarn(
      `Failed to update the build-id cache (${cacheFilename}): ${thrownError}`,
    );
  }
  return buildId;
}

async function cleanupOutdatedBrowsers() {
  for (const browser of Object.values(browserEnumMap)) {
    const browsersDir = upath.join(getPuppeteerCacheDir(), browser);
    if (!fs.existsSync(browsersDir)) {
      continue;
    }
    let entries: string[];
    try {
      entries = fs.readdirSync(browsersDir);
    } catch (error) {
      const thrownError = toError(error);
      Logger.logWarn(
        `Failed to list the installed browsers (${browsersDir}): ${thrownError}`,
      );
      continue;
    }
    for (const entry of entries) {
      const entryPath = upath.join(browsersDir, entry);
      try {
        const stat = fs.statSync(entryPath);
        // Files that are not directories are temporary files created
        // during downloads and should be deleted.
        if (
          !stat.isDirectory() ||
          entry.startsWith('.removing-') ||
          Date.now() - stat.mtimeMs > 7 * 24 * 60 * 60 * 1000
        ) {
          Logger.debug(`Removing outdated browser at ${entryPath}`);
          // Recursive removal is not atomic, so move the entry away first to
          // avoid leaving a partially removed browser that looks usable.
          const removingPath = upath.join(
            browsersDir,
            `.removing-${randomUUID()}`,
          );
          await fs.promises.rename(entryPath, removingPath);
          await fs.promises.rm(removingPath, { recursive: true, force: true });
        }
      } catch (error) {
        const thrownError = toError(error);
        Logger.logWarn(
          `Failed to remove the outdated browser (${entryPath}): ${thrownError}`,
        );
      }
    }
  }
}

export async function getExecutableBrowserPath({
  type,
  tag,
}: ResolvedTaskConfig['browser']): Promise<string> {
  const browsers = await importNodeModule('@puppeteer/browsers');
  const buildId = await resolveBuildId({ type, tag, browsers });
  return browsers.computeExecutablePath({
    cacheDir: getPuppeteerCacheDir(),
    browser: browserEnumMap[type],
    buildId,
  });
}

function checkBrowserAvailability(path: string): boolean {
  return fs.existsSync(path);
}

async function downloadBrowser({
  type,
  tag,
}: ResolvedTaskConfig['browser']): Promise<string> {
  const browsers = await importNodeModule('@puppeteer/browsers');
  const buildId = await resolveBuildId({ type, tag, browsers });
  const executablePath = browsers.computeExecutablePath({
    cacheDir: getPuppeteerCacheDir(),
    browser: browserEnumMap[type],
    buildId,
  });

  if (isInContainer()) {
    const defaultBrowserVersion = getDefaultBrowserTag('chrome');
    Logger.logWarn(
      `The container you are using already includes a browser (chrome@${defaultBrowserVersion}); however, the specified browser ${type}@${tag} was not found. Downloading the browser inside the container may take a long time. Consider using a container image that includes the required browser version.`,
    );
  }

  const browsersDir = upath.join(getPuppeteerCacheDir(), browserEnumMap[type]);
  fs.mkdirSync(browsersDir, { recursive: true });
  // Install in a directory of its own so that interrupted or concurrent
  // installations never expose an incomplete browser at the final path.
  const stagingDir = await fs.promises.mkdtemp(
    upath.join(browsersDir, '.installing-'),
  );
  const unregisterCleanup = registerCleanupHandler(
    'Removing the browser staging directory',
    () => {
      // A child process may still be extracting files, so retry the removal.
      fs.rmSync(stagingDir, { recursive: true, force: true, maxRetries: 3 });
    },
  );
  try {
    using _ = Logger.suspendLogging(
      'Rendering browser is not installed yet. Downloading now.',
    );
    const installedBrowser = await browsers.install({
      cacheDir: stagingDir,
      browser: browserEnumMap[type],
      buildId,
      downloadProgressCallback: 'default',
    });
    const destination = upath.join(
      browsersDir,
      upath.basename(installedBrowser.path),
    );
    const hasIncompleteBrowser = () =>
      fs.existsSync(destination) && !checkBrowserAvailability(executablePath);
    // Versions that extracted in place may have left an incomplete browser.
    if (hasIncompleteBrowser()) {
      try {
        await fs.promises.rename(
          destination,
          upath.join(stagingDir, 'incomplete'),
        );
      } catch (error) {
        // Another process may have replaced it in the meantime.
        if (hasIncompleteBrowser()) {
          throw error;
        }
      }
    }
    try {
      await fs.promises.rename(installedBrowser.path, destination);
    } catch (error) {
      // Another process may have installed the same build in the meantime.
      if (!checkBrowserAvailability(executablePath)) {
        throw error;
      }
    }
  } finally {
    await fs.promises
      .rm(stagingDir, { recursive: true, force: true })
      .catch((error: unknown) => {
        Logger.debug(`Failed to remove ${stagingDir}: ${toError(error)}`);
      });
    unregisterCleanup();
  }
  return executablePath;
}

async function resolveExecutableBrowser(
  browserConfig: ResolvedTaskConfig['browser'],
): Promise<string> {
  let executableBrowser = browserConfig.executablePath;
  Logger.debug(`Specified browser path: ${executableBrowser}`);
  if (executableBrowser) {
    if (!checkBrowserAvailability(executableBrowser)) {
      throw new Error(
        `Cannot find the browser. Please check the executable browser path: ${executableBrowser}`,
      );
    }
  } else if (
    detectBrowserPlatform() === 'linux_arm' &&
    browserConfig.type === 'chromium'
  ) {
    Logger.logInfo(
      'The official Chromium binaries are not available for ARM64 Linux. Using the system-installed Chromium browser instead.',
    );
    executableBrowser = '/usr/bin/chromium';
  } else {
    executableBrowser = await getExecutableBrowserPath(browserConfig);
    Logger.debug(`Using default browser: ${executableBrowser}`);
    if (!checkBrowserAvailability(executableBrowser)) {
      // The browser isn't downloaded first time starting CLI so try to download it
      await cleanupOutdatedBrowsers();
      executableBrowser = await downloadBrowser(browserConfig);
    }
  }
  return executableBrowser;
}

async function connectBrowser({
  browserURL,
  protocolTimeout,
  signal,
}: {
  browserURL: string;
  protocolTimeout: number;
  signal?: AbortSignal;
}): Promise<{
  browser: Browser;
  browserContext: BrowserContext;
  closeBrowser: () => Promise<void>;
}> {
  const puppeteer = await importNodeModule('puppeteer-core');
  signal?.throwIfAborted();
  const browser = await puppeteer
    .connect({ browserURL, protocolTimeout })
    .catch((cause: unknown) => {
      signal?.throwIfAborted();
      throw new Error(
        `Cannot connect to Chromium at ${browserURL}: ${toError(cause).message}`,
        {
          cause,
        },
      );
    });

  if (signal?.aborted) {
    await closeBrowserAfterError(() => browser.disconnect());
    signal.throwIfAborted();
  }

  const contextCreation = browser.createBrowserContext();
  // oxlint-disable-next-line prefer-const -- assign when registering closeBrowser below
  let unregister: () => void;
  let closePromise: Promise<void> | undefined;
  const closeBrowser = () =>
    (closePromise ??= (async () => {
      try {
        await (await contextCreation).close();
      } catch (error) {
        Logger.debug('Failed to release Chromium context', error);
      } finally {
        unregister();
        await browser.disconnect();
      }
    })());
  unregister = registerCleanupHandler(
    'Releasing Chromium context and connection',
    closeBrowser,
    { prepend: true },
  );
  try {
    const browserContext = await contextCreation;
    signal?.throwIfAborted();
    return { browser, browserContext, closeBrowser };
  } catch (error) {
    await closeBrowserAfterError(closeBrowser);
    throw error;
  }
}

export async function launchPreview({
  mode,
  url,
  signal,
  onBeforeBrowserOpen,
  onBrowserOpen,
  onPageOpen,
  config: {
    browser: browserConfig,
    proxy,
    sandbox,
    ignoreHttpsErrors,
    timeout,
  },
}: {
  mode: 'preview' | 'build';
  url: string;
  signal?: AbortSignal;
  onBeforeBrowserOpen?: () => void;
  onBrowserOpen?: (browser: Browser) => void | Promise<void>;
  onPageOpen?: (
    page: Page,
    closeBrowser: () => Promise<void>,
  ) => void | Promise<void>;
  config: Pick<
    ResolvedTaskConfig,
    'browser' | 'proxy' | 'sandbox' | 'ignoreHttpsErrors' | 'timeout'
  >;
}): Promise<{
  browser: Browser;
  page: Page;
  closeBrowser: () => Promise<void>;
}> {
  signal?.throwIfAborted();
  const browserURL = mode === 'build' ? browserConfig.url : undefined;
  let session;
  if (browserURL) {
    onBeforeBrowserOpen?.();
    session = await connectBrowser({
      browserURL,
      protocolTimeout: timeout,
      signal,
    });
  } else {
    const executablePath = await resolveExecutableBrowser(browserConfig);
    signal?.throwIfAborted();
    onBeforeBrowserOpen?.();
    session = await launchBrowser({
      browserType: browserConfig.type,
      executablePath,
      proxy,
      headless: mode === 'build',
      noSandbox: !sandbox,
      disableDevShmUsage: isInContainer(),
      ignoreHttpsErrors,
      timeout,
    });
  }
  const { browser, browserContext, closeBrowser } = session;

  const page = await runBrowserOperationWithAbort({
    signal,
    closeBrowser,
    closeOnError: mode === 'build',
    operation: async () => {
      await onBrowserOpen?.(browser);
      signal?.throwIfAborted();
      const previewPage = browserURL
        ? await browserContext.newPage()
        : ((await browserContext.pages())[0] ??
          (await browserContext.newPage()));
      // This viewport size is important to detect headless environment in Vivliostyle viewer
      // https://github.com/vivliostyle/vivliostyle.js/blob/73bcf323adcad80126b0175630609451ccd09d8a/packages/core/src/vivliostyle/vgen.ts#L2489-L2500
      await previewPage.setViewport(
        mode === 'build' ? { width: 800, height: 600 } : null,
      );
      await onPageOpen?.(previewPage, closeBrowser);

      // Prevent confirm dialog from being auto-dismissed
      previewPage.on('dialog', () => {});

      if (proxy?.username && proxy?.password) {
        await previewPage.authenticate({
          username: proxy.username,
          password: proxy.password,
        });
      }
      await previewPage.goto(url, { signal });
      return previewPage;
    },
  });

  return { browser, page, closeBrowser };
}
