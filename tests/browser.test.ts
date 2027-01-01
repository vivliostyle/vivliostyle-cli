import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BrowserPlatform } from '../src/util.js';

const mockedLaunch = vi.hoisted(() =>
  vi.fn<(options?: unknown) => Promise<unknown>>(),
);
const mockedConnect = vi.hoisted(() =>
  vi.fn<(options?: unknown) => Promise<unknown>>(),
);
const mockedRegisterCleanupHandler = vi.hoisted(() =>
  vi.fn<(message: string, handler: () => void | Promise<void>) => () => void>(),
);
const mockedUseTmpDirectory = vi.hoisted(() =>
  vi.fn<() => Promise<[string, () => void]>>(() =>
    Promise.resolve(['/tmp/vivliostyle-home-test', () => {}]),
  ),
);
const mockedDetectBrowserPlatform = vi.hoisted(() =>
  vi.fn<() => BrowserPlatform | undefined>(),
);
const mockedResolveBuildId = vi.hoisted(() =>
  vi.fn<
    (browser: string, platform: BrowserPlatform, tag: string) => Promise<string>
  >(),
);
const mockedComputeExecutablePath = vi.hoisted(() =>
  vi.fn<
    (options: { cacheDir: string; browser: string; buildId: string }) => string
  >(),
);

const mockedInstall = vi.hoisted(() =>
  vi.fn<(options: { cacheDir: string }) => Promise<{ path: string }>>(),
);
const mockedGetCacheDir = vi.hoisted(() =>
  vi.fn<() => string>(() => '/__vivliostyle_browser_test_cache__'),
);

vi.mock('../src/node-modules.js', () => ({
  importNodeModule: vi.fn<(name: string) => Promise<unknown>>((name) =>
    Promise.resolve(
      name === 'puppeteer-core'
        ? { launch: mockedLaunch, connect: mockedConnect }
        : {
            resolveBuildId: mockedResolveBuildId,
            computeExecutablePath: mockedComputeExecutablePath,
            install: mockedInstall,
          },
    ),
  ),
}));

vi.mock('../src/util.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/util.js')>();
  return {
    ...actual,
    detectBrowserPlatform: mockedDetectBrowserPlatform,
    getCacheDir: mockedGetCacheDir,
    isInContainer: () => false,
    registerCleanupHandler: mockedRegisterCleanupHandler,
    useTmpDirectory: mockedUseTmpDirectory,
  };
});

import { launchPreview } from '../src/browser.js';

describe('launchPreview', () => {
  let registeredCleanupHandler: (() => void | Promise<void>) | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    registeredCleanupHandler = undefined;
    mockedRegisterCleanupHandler.mockImplementation((_message, handler) => {
      registeredCleanupHandler = handler;
      return () => {
        registeredCleanupHandler = undefined;
      };
    });
  });

  describe('external Chromium', () => {
    const browserURL = 'http://127.0.0.1:9222';
    const open = () =>
      launchPreview({
        mode: 'build',
        url: 'http://127.0.0.1:3000',
        config: {
          browser: {
            type: 'chrome',
            tag: 'stable',
            executablePath: undefined,
            url: browserURL,
          },
          proxy: undefined,
          sandbox: false,
          ignoreHttpsErrors: false,
          timeout: 1000,
        },
      });

    it('closes its context and disconnects once', async () => {
      const page = {
        setViewport: vi.fn<() => void>(),
        on: vi.fn<() => void>(),
        goto: vi.fn<() => void>(),
      };
      const context = {
        newPage: vi.fn<() => typeof page>().mockReturnValue(page),
        close: vi.fn<() => void>(),
      };
      const browser = {
        createBrowserContext: vi
          .fn<() => typeof context>()
          .mockReturnValue(context),
        disconnect: vi.fn<() => void>(),
        close: vi.fn<() => void>(),
      };
      mockedConnect.mockResolvedValueOnce(browser);

      const result = await open();
      expect(mockedConnect).toHaveBeenCalledWith({
        browserURL,
        protocolTimeout: 1000,
      });
      expect(browser.createBrowserContext).toHaveBeenCalledOnce();
      expect(context.newPage).toHaveBeenCalledOnce();
      expect(result.page).toBe(page);
      await Promise.all([result.closeBrowser(), registeredCleanupHandler?.()]);
      expect(context.close).toHaveBeenCalledOnce();
      expect(browser.disconnect).toHaveBeenCalledOnce();
      expect(browser.close).not.toHaveBeenCalled();
      expect(mockedLaunch).not.toHaveBeenCalled();
      expect(mockedResolveBuildId).not.toHaveBeenCalled();
    });

    it('disconnects when context creation fails', async () => {
      const error = new Error('Cannot create context');
      const browser = {
        createBrowserContext: vi
          .fn<() => Promise<never>>()
          .mockRejectedValue(error),
        disconnect: vi.fn<() => void>(),
      };
      mockedConnect.mockResolvedValueOnce(browser);

      await expect(open()).rejects.toThrow(error);
      expect(browser.disconnect).toHaveBeenCalledOnce();
      expect(registeredCleanupHandler).toBeUndefined();
    });

    it('unregisters before a failing disconnect and preserves the setup error', async () => {
      const error = new Error('Cannot create context');
      const cleanupAtDisconnect =
        vi.fn<(handler: typeof registeredCleanupHandler) => void>();
      const disconnect = vi.fn<() => Promise<void>>(() => {
        cleanupAtDisconnect(registeredCleanupHandler);
        return Promise.reject(new Error('Cannot disconnect'));
      });
      mockedConnect.mockResolvedValueOnce({
        createBrowserContext: vi
          .fn<() => Promise<never>>()
          .mockRejectedValue(error),
        disconnect,
      });

      await expect(open()).rejects.toBe(error);
      expect(disconnect).toHaveBeenCalledOnce();
      expect(cleanupAtDisconnect.mock.calls[0]?.[0]).toBeUndefined();
      expect(registeredCleanupHandler).toBeUndefined();
    });

    it('reports connection errors without launching a browser', async () => {
      mockedConnect.mockRejectedValueOnce(new Error('Connection refused'));

      await expect(open()).rejects.toThrow(
        `Cannot connect to Chromium at ${browserURL}`,
      );
      expect(mockedLaunch).not.toHaveBeenCalled();
    });
  });

  function launchWithNavigation(
    mode: 'preview' | 'build',
    goto: () => Promise<never>,
    signal?: AbortSignal,
  ) {
    const close = vi.fn<() => Promise<void>>().mockResolvedValue();
    mockedLaunch.mockResolvedValueOnce({
      browserContexts: () => [
        {
          pages: () => [
            {
              setViewport: vi.fn<() => void>(),
              on: vi.fn<() => void>(),
              goto,
            },
          ],
        },
      ],
      close,
    });
    const result = launchPreview({
      mode,
      signal,
      url: 'http://127.0.0.1:3000',
      config: {
        browser: {
          type: 'chrome',
          tag: 'stable',
          executablePath: process.execPath,
        },
        proxy: undefined,
        sandbox: false,
        ignoreHttpsErrors: false,
        timeout: 1000,
      },
    });
    return { close, result };
  }

  it.each([
    ['preview', 0],
    ['build', 1],
  ] as const)(
    'preserves navigation errors in %s and closes the browser %i time(s)',
    async (mode, closeCount) => {
      const error = new Error('Navigation failed');
      const { close, result } = launchWithNavigation(mode, () =>
        Promise.reject(error),
      );

      await expect(result).rejects.toBe(error);
      expect(close).toHaveBeenCalledTimes(closeCount);
    },
  );

  it('closes the preview browser when navigation is aborted', async () => {
    const controller = new AbortController();
    const reason = new Error('Preview cancelled');
    const { close, result } = launchWithNavigation(
      'preview',
      () => {
        controller.abort(reason);
        return Promise.reject(new Error('Navigation interrupted'));
      },
      controller.signal,
    );

    await expect(result).rejects.toBe(reason);
    expect(close).toHaveBeenCalledOnce();
  });

  it('disables Puppeteer signal handlers', async () => {
    mockedLaunch.mockResolvedValue({
      browserContexts: () => [
        {
          pages: () => [],
          newPage: () => ({
            setViewport: vi.fn<() => void>(),
            on: vi.fn<() => void>(),
            authenticate: vi.fn<() => void>(),
            goto: vi.fn<() => void>(),
          }),
        },
      ],
      close: vi.fn<() => void>(),
    });

    await launchPreview({
      mode: 'build',
      url: 'https://example.com',
      config: {
        browser: {
          type: 'chrome',
          tag: 'stable',
          executablePath: process.execPath,
        },
        proxy: undefined,
        sandbox: false,
        ignoreHttpsErrors: false,
        timeout: 1000,
      },
    });

    expect(mockedLaunch).toHaveBeenCalledOnce();
    expect(mockedLaunch.mock.calls[0][0]).toMatchObject({
      env: expect.any(Object),
      handleSIGINT: false,
      handleSIGTERM: false,
      handleSIGHUP: false,
    });
  });

  it('applies the configured timeout to browser startup and protocol calls', async () => {
    mockedLaunch.mockRejectedValue(new Error('Browser launch stopped'));

    await expect(
      launchPreview({
        mode: 'build',
        url: 'https://example.com',
        config: {
          browser: {
            type: 'chrome',
            tag: 'stable',
            executablePath: process.execPath,
          },
          proxy: undefined,
          sandbox: false,
          ignoreHttpsErrors: false,
          timeout: 1000,
        },
      }),
    ).rejects.toThrow('Browser launch stopped');

    expect(mockedLaunch.mock.calls[0][0]).toMatchObject({
      timeout: 1000,
      protocolTimeout: 1000,
    });
  });

  it.each([
    {
      bypass: 'localhost,127.0.0.1',
      expected: '<-loopback>;localhost;127.0.0.1',
    },
    { bypass: undefined, expected: '<-loopback>' },
    { bypass: ' , localhost, , ', expected: '<-loopback>;localhost' },
    { bypass: ' , ', expected: '<-loopback>' },
  ])('applies proxy bypass rules: $expected', async ({ bypass, expected }) => {
    mockedLaunch.mockResolvedValue({
      browserContexts: () => [
        {
          pages: () => [],
          newPage: () => ({
            setViewport: vi.fn<() => void>(),
            on: vi.fn<() => void>(),
            goto: vi.fn<() => void>(),
          }),
        },
      ],
      close: vi.fn<() => void>(),
    });

    await launchPreview({
      mode: 'build',
      url: 'http://localhost',
      config: {
        browser: {
          type: 'chrome',
          tag: 'stable',
          executablePath: process.execPath,
        },
        proxy: {
          server: 'http://localhost:3128',
          bypass,
          username: undefined,
          password: undefined,
        },
        sandbox: false,
        ignoreHttpsErrors: false,
        timeout: 1000,
      },
    });

    expect(mockedLaunch.mock.calls[0][0]).toMatchObject({
      args: expect.arrayContaining([`--proxy-bypass-list=${expected}`]),
    });
  });
  it.each([
    ['firefox', { 'network.lna.blocking': false }],
    ['chrome', undefined],
  ] as const)(
    'sets the Firefox Local Network Access pref only for %s',
    async (type, expectedPrefs) => {
      mockedLaunch.mockRejectedValue(new Error('Browser launch stopped'));

      await expect(
        launchPreview({
          mode: 'build',
          url: 'https://example.com',
          config: {
            browser: { type, tag: 'stable', executablePath: process.execPath },
            proxy: undefined,
            sandbox: false,
            ignoreHttpsErrors: false,
            timeout: 1000,
          },
        }),
      ).rejects.toThrow('Browser launch stopped');

      expect(mockedLaunch.mock.calls[0][0]).toMatchObject({
        extraPrefsFirefox: expectedPrefs,
      });
    },
  );

  it('shares browser closure between callers and cleanup', async () => {
    let resolveClose: (() => void) | undefined;
    const browserClose = vi.fn<() => Promise<void>>(
      () =>
        new Promise<void>((resolve) => {
          resolveClose = resolve;
        }),
    );
    mockedLaunch.mockResolvedValue({
      browserContexts: () => [
        {
          pages: () => [],
          newPage: () => ({
            setViewport: vi.fn<() => void>(),
            on: vi.fn<() => void>(),
            authenticate: vi.fn<() => void>(),
            goto: vi.fn<() => void>(),
          }),
        },
      ],
      close: browserClose,
    });

    const { closeBrowser } = await launchPreview({
      mode: 'build',
      url: 'https://example.com',
      config: {
        browser: {
          type: 'chrome',
          tag: 'stable',
          executablePath: process.execPath,
        },
        proxy: undefined,
        sandbox: false,
        ignoreHttpsErrors: false,
        timeout: 1000,
      },
    });

    const directClose = closeBrowser();
    const cleanupClose = registeredCleanupHandler?.();

    expect(cleanupClose).toBe(directClose);
    await vi.waitFor(() => {
      expect(browserClose).toHaveBeenCalledOnce();
    });

    resolveClose?.();
    await Promise.all([directClose, cleanupClose]);
  });

  it('registers cleanup before browser launch completes', async () => {
    let resolveLaunch:
      | ((browser: {
          browserContexts: () => never[];
          close: () => Promise<void>;
        }) => void)
      | undefined;
    const browserClose = vi.fn<() => Promise<void>>(async () => {});
    mockedLaunch.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveLaunch = resolve;
        }),
    );

    const launching = launchPreview({
      mode: 'build',
      url: 'https://example.com',
      config: {
        browser: {
          type: 'chrome',
          tag: 'stable',
          executablePath: process.execPath,
        },
        proxy: undefined,
        sandbox: false,
        ignoreHttpsErrors: false,
        timeout: 1000,
      },
    });

    await vi.waitFor(() => {
      expect(registeredCleanupHandler).toBeDefined();
    });
    const cleanup = registeredCleanupHandler?.();
    expect(browserClose).not.toHaveBeenCalled();

    resolveLaunch?.({
      browserContexts: () => [],
      close: browserClose,
    });

    await cleanup;
    expect(browserClose).toHaveBeenCalledOnce();
    await expect(launching).rejects.toThrow(Error);
  });
});

describe('browser executable resolution', () => {
  const chromePlatforms = [
    'linux',
    'linux_arm',
    'mac',
    'mac_arm',
    'win32',
    'win64',
  ] as const satisfies readonly BrowserPlatform[];

  const launch = (type: 'chrome' | 'chromium') =>
    launchPreview({
      mode: 'build',
      url: 'https://example.com',
      config: {
        browser: {
          type,
          tag: 'stable',
          executablePath: undefined,
        },
        proxy: undefined,
        sandbox: false,
        ignoreHttpsErrors: false,
        timeout: 1000,
      },
    });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(fs, 'readFileSync').mockImplementation(() => {
      throw new Error('Browser cache is unavailable');
    });
    vi.spyOn(fs, 'mkdirSync').mockImplementation(() => {});
    vi.spyOn(fs, 'writeFileSync').mockImplementation(() => {});
    mockedLaunch.mockRejectedValue(new Error('Browser launch stopped'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(chromePlatforms)(
    'uses the resolved Chrome for Testing executable on %s',
    async (platform) => {
      mockedDetectBrowserPlatform.mockReturnValue(platform);
      mockedResolveBuildId.mockResolvedValue('resolved-build-id');
      mockedComputeExecutablePath.mockReturnValue(process.execPath);

      await expect(launch('chrome')).rejects.toThrow('Browser launch stopped');

      expect(mockedResolveBuildId).toHaveBeenCalledWith(
        'chrome',
        platform,
        'stable',
      );
      expect(mockedLaunch).toHaveBeenCalledWith(
        expect.objectContaining({ executablePath: process.execPath }),
      );
    },
  );

  it('calls onBeforeBrowserOpen once the executable is resolved and before the launch', async () => {
    const steps: string[] = [];
    mockedDetectBrowserPlatform.mockReturnValue('linux');
    mockedResolveBuildId.mockResolvedValue('resolved-build-id');
    mockedComputeExecutablePath.mockImplementation(() => {
      steps.push('resolve executable');
      return process.execPath;
    });
    mockedLaunch.mockImplementation(() => {
      steps.push('launch');
      return Promise.reject(new Error('Browser launch stopped'));
    });

    await expect(
      launchPreview({
        mode: 'build',
        url: 'https://example.com',
        onBeforeBrowserOpen: () => {
          steps.push('onBeforeBrowserOpen');
        },
        config: {
          browser: {
            type: 'chrome',
            tag: 'stable',
            executablePath: undefined,
          },
          proxy: undefined,
          sandbox: false,
          ignoreHttpsErrors: false,
          timeout: 1000,
        },
      }),
    ).rejects.toThrow('Browser launch stopped');

    expect(steps).toEqual([
      'resolve executable',
      'onBeforeBrowserOpen',
      'launch',
    ]);
  });

  it('uses the system Chromium executable on Linux ARM64', async () => {
    mockedDetectBrowserPlatform.mockReturnValue('linux_arm');

    await expect(launch('chromium')).rejects.toThrow('Browser launch stopped');

    expect(mockedResolveBuildId).not.toHaveBeenCalled();
    expect(mockedLaunch).toHaveBeenCalledWith(
      expect.objectContaining({ executablePath: '/usr/bin/chromium' }),
    );
  });
});

describe('browser cache cleanup', () => {
  const buildId = '150.0.0.0';
  let cacheDir: string;
  let chromeDir: string;

  const launch = () =>
    launchPreview({
      mode: 'build',
      url: 'https://example.com',
      config: {
        browser: { type: 'chrome', tag: buildId, executablePath: undefined },
        proxy: undefined,
        sandbox: false,
        ignoreHttpsErrors: false,
        timeout: 1000,
      },
    });
  const addBrowser = (name: string, ageInDays: number) => {
    const dir = path.join(chromeDir, name);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'resource'), '');
    const time = new Date(Date.now() - ageInDays * 24 * 60 * 60 * 1000);
    fs.utimesSync(dir, time, time);
  };
  const addExecutable = (installedDir: string) => {
    const dir = path.join(installedDir, 'chrome-linux64');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'chrome'), '');
  };
  const errorWithCode = (code: string) =>
    Object.assign(new Error(`${code}: mocked`), { code });

  beforeEach(() => {
    vi.clearAllMocks();
    cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-browser-cleanup-'));
    chromeDir = path.join(cacheDir, 'browsers', 'chrome');
    fs.mkdirSync(chromeDir, { recursive: true });
    mockedGetCacheDir.mockReturnValue(cacheDir);
    mockedDetectBrowserPlatform.mockReturnValue('linux');
    mockedResolveBuildId.mockResolvedValue(buildId);
    const executablePath = path.join(
      chromeDir,
      `linux-${buildId}`,
      'chrome-linux64',
      'chrome',
    );
    mockedComputeExecutablePath.mockReturnValue(executablePath);
    mockedInstall.mockImplementation(({ cacheDir: installCacheDir }) => {
      const installedDir = path.join(
        installCacheDir,
        'chrome',
        `linux-${buildId}`,
      );
      addExecutable(installedDir);
      return Promise.resolve({ path: installedDir });
    });
    mockedLaunch.mockRejectedValue(new Error('Browser launch stopped'));
    mockedRegisterCleanupHandler.mockReset().mockReturnValue(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    mockedGetCacheDir.mockReturnValue('/__vivliostyle_browser_test_cache__');
    fs.rmSync(cacheDir, { recursive: true, force: true });
  });

  it('removes the leftovers of interrupted installations and removals', async () => {
    addBrowser(`linux-${buildId}`, 0);
    addBrowser('.removing-interrupted', 0);
    addBrowser('linux-140.0.0.0', 8);
    addBrowser('linux-149.0.0.0', 1);
    fs.writeFileSync(path.join(chromeDir, `${buildId}-chrome.zip`), '');

    await expect(launch()).rejects.toThrow('Browser launch stopped');

    expect(fs.readdirSync(chromeDir).toSorted()).toEqual([
      'linux-149.0.0.0',
      `linux-${buildId}`,
    ]);
    expect(fs.readdirSync(path.join(chromeDir, `linux-${buildId}`))).toEqual([
      'chrome-linux64',
    ]);
    expect(mockedInstall).toHaveBeenCalledOnce();
  });

  it('leaves an outdated browser intact when it is locked', async () => {
    addBrowser('linux-140.0.0.0', 8);
    vi.spyOn(fs.promises, 'rename').mockRejectedValueOnce(
      errorWithCode('EPERM'),
    );

    await expect(launch()).rejects.toThrow('Browser launch stopped');

    expect(fs.readdirSync(path.join(chromeDir, 'linux-140.0.0.0'))).toEqual([
      'resource',
    ]);
    expect(mockedInstall).toHaveBeenCalledOnce();
  });

  it('does not leave a partially removed browser at its original path', async () => {
    addBrowser('linux-140.0.0.0', 8);
    vi.spyOn(fs.promises, 'rm').mockRejectedValueOnce(errorWithCode('EBUSY'));

    await expect(launch()).rejects.toThrow('Browser launch stopped');

    expect(fs.readdirSync(chromeDir).toSorted()).toEqual([
      expect.stringMatching(/^\.removing-/v),
      `linux-${buildId}`,
    ]);
    expect(mockedInstall).toHaveBeenCalledOnce();
  });

  it('does not expose an incomplete browser when the installation fails', async () => {
    mockedInstall.mockImplementation(({ cacheDir: installCacheDir }) => {
      addExecutable(path.join(installCacheDir, 'chrome', `linux-${buildId}`));
      return Promise.reject(new Error('Extraction failed'));
    });

    await expect(launch()).rejects.toThrow('Extraction failed');

    expect(fs.readdirSync(chromeDir)).toEqual([]);
  });

  it('allows concurrent installations of the same browser', async () => {
    const install = mockedInstall.getMockImplementation()!;
    mockedInstall.mockImplementation(async (options) => {
      const installed = await install(options);
      await vi.waitUntil(() => mockedInstall.mock.calls.length === 2);
      return installed;
    });

    const results = await Promise.allSettled([launch(), launch()]);

    for (const result of results) {
      expect(result).toMatchObject({
        reason: { message: 'Browser launch stopped' },
      });
    }
    expect(mockedInstall).toHaveBeenCalledTimes(2);
    expect(fs.readdirSync(chromeDir)).toEqual([`linux-${buildId}`]);
  });

  it('allows concurrent installations to replace the same incomplete browser', async () => {
    addBrowser(`linux-${buildId}`, 0);
    const install = mockedInstall.getMockImplementation()!;
    const secondInstall = Promise.withResolvers<{ path: string }>();
    mockedInstall
      .mockImplementationOnce(async (options) => {
        const installed = await install(options);
        await secondInstall.promise;
        return installed;
      })
      .mockImplementationOnce((options) => {
        secondInstall.resolve(install(options));
        return secondInstall.promise;
      });

    const results = await Promise.allSettled([launch(), launch()]);

    for (const result of results) {
      expect(result).toMatchObject({
        reason: { message: 'Browser launch stopped' },
      });
    }
    expect(fs.readdirSync(chromeDir)).toEqual([`linux-${buildId}`]);
    expect(fs.readdirSync(path.join(chromeDir, `linux-${buildId}`))).toEqual([
      'chrome-linux64',
    ]);
  });

  it('removes the staging directory when the process is terminated', async () => {
    const unregister = vi.fn<() => void>();
    mockedRegisterCleanupHandler.mockReturnValueOnce(unregister);
    const install = mockedInstall.getMockImplementation()!;
    mockedInstall.mockImplementation(async (options) => {
      await install(options);
      await mockedRegisterCleanupHandler.mock.calls[0][1]();
      expect(fs.readdirSync(chromeDir)).toEqual([]);
      throw new Error('Installation terminated');
    });

    await expect(launch()).rejects.toThrow('Installation terminated');

    expect(unregister).toHaveBeenCalledOnce();
  });

  it('launches the installed build when the tag resolves to a newer one', async () => {
    const newBuildId = '151.0.0.0';
    mockedResolveBuildId
      .mockResolvedValueOnce(buildId)
      .mockResolvedValueOnce(newBuildId);
    mockedComputeExecutablePath.mockImplementation((options) =>
      path.join(
        chromeDir,
        `linux-${options.buildId}`,
        'chrome-linux64',
        'chrome',
      ),
    );
    mockedInstall.mockImplementation(({ cacheDir: installCacheDir }) => {
      const installedDir = path.join(
        installCacheDir,
        'chrome',
        `linux-${newBuildId}`,
      );
      addExecutable(installedDir);
      return Promise.resolve({ path: installedDir });
    });

    await expect(launch()).rejects.toThrow('Browser launch stopped');

    expect(mockedLaunch).toHaveBeenCalledWith(
      expect.objectContaining({
        executablePath: path.join(
          chromeDir,
          `linux-${newBuildId}`,
          'chrome-linux64',
          'chrome',
        ),
      }),
    );
  });
});

describe('writable HOME fallback', () => {
  const originalPlatform = process.platform;
  const setPlatform = (value: NodeJS.Platform) => {
    Object.defineProperty(process, 'platform', {
      value,
      configurable: true,
    });
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockedLaunch.mockResolvedValue({
      browserContexts: () => [
        {
          pages: () => [],
          newPage: () => ({
            setViewport: vi.fn<() => void>(),
            on: vi.fn<() => void>(),
            authenticate: vi.fn<() => void>(),
            goto: vi.fn<() => void>(),
          }),
        },
      ],
      close: vi.fn<() => void>(),
    });
  });

  afterEach(() => {
    setPlatform(originalPlatform);
    vi.unstubAllEnvs();
  });

  const launch = () =>
    launchPreview({
      mode: 'build',
      url: 'https://example.com',
      config: {
        browser: {
          type: 'chrome',
          tag: 'stable',
          executablePath: process.execPath,
        },
        proxy: undefined,
        sandbox: false,
        ignoreHttpsErrors: false,
        timeout: 1000,
      },
    });

  const launchedEnv = () =>
    (mockedLaunch.mock.calls[0][0] as { env: NodeJS.ProcessEnv }).env;

  it('replaces an unwritable HOME with a temp directory on Linux', async () => {
    setPlatform('linux');
    vi.stubEnv('HOME', '/__vivliostyle_nonexistent_home__');

    await launch();

    expect(mockedUseTmpDirectory).toHaveBeenCalledOnce();
    expect(launchedEnv().HOME).toBe('/tmp/vivliostyle-home-test');
  });

  it('keeps a writable HOME untouched on Linux', async () => {
    setPlatform('linux');
    vi.stubEnv('HOME', os.tmpdir());

    await launch();

    expect(mockedUseTmpDirectory).not.toHaveBeenCalled();
    expect(launchedEnv().HOME).toBe(os.tmpdir());
  });

  it('does not touch HOME on non-Linux platforms', async () => {
    setPlatform('darwin');
    vi.stubEnv('HOME', '/__vivliostyle_nonexistent_home__');

    await launch();

    expect(mockedUseTmpDirectory).not.toHaveBeenCalled();
    expect(launchedEnv().HOME).toBe('/__vivliostyle_nonexistent_home__');
  });
});

describe('macOS UI language flags', () => {
  const originalPlatform = process.platform;
  const setPlatform = (value: NodeJS.Platform) => {
    Object.defineProperty(process, 'platform', {
      value,
      configurable: true,
    });
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockedLaunch.mockResolvedValue({
      browserContexts: () => [
        {
          pages: () => [],
          newPage: () => ({
            setViewport: vi.fn<() => void>(),
            on: vi.fn<() => void>(),
            authenticate: vi.fn<() => void>(),
            goto: vi.fn<() => void>(),
          }),
        },
      ],
      close: vi.fn<() => void>(),
    });
  });

  afterEach(() => {
    setPlatform(originalPlatform);
  });

  const launchedArgs = async (
    mode: 'preview' | 'build',
    type: 'chrome' | 'chromium' | 'firefox',
  ) => {
    await launchPreview({
      mode,
      url: 'https://example.com',
      config: {
        browser: { type, tag: 'stable', executablePath: process.execPath },
        proxy: undefined,
        sandbox: true,
        ignoreHttpsErrors: false,
        timeout: 1000,
      },
    });
    return (mockedLaunch.mock.calls[0][0] as { args: string[] }).args;
  };

  // #987: the default fonts follow AppleLanguages, so build (headless) and
  // preview must both get it to render with the same fonts.
  it.each([
    ['preview', 'chrome'],
    ['build', 'chrome'],
    ['preview', 'chromium'],
    ['build', 'chromium'],
  ] as const)(
    'passes -AppleLanguages (en) on macOS in %s mode with %s',
    async (mode, type) => {
      setPlatform('darwin');
      const args = await launchedArgs(mode, type);
      const index = args.indexOf('-AppleLanguages');
      expect(index).toBeGreaterThanOrEqual(0);
      expect(args[index + 1]).toBe('(en)');
    },
  );

  it.each(['preview', 'build'] as const)(
    'omits -AppleLanguages for Firefox on macOS in %s mode',
    async (mode) => {
      setPlatform('darwin');
      const args = await launchedArgs(mode, 'firefox');
      expect(args).not.toContain('-AppleLanguages');
      expect(args).not.toContain('(en)');
    },
  );

  it.each([
    ['linux', 'build'],
    ['linux', 'preview'],
    ['win32', 'build'],
    ['win32', 'preview'],
  ] as const)(
    'omits -AppleLanguages on %s in %s mode',
    async (platform, mode) => {
      setPlatform(platform);
      const args = await launchedArgs(mode, 'chrome');
      expect(args).toContain('--lang=en');
      expect(args).not.toContain('-AppleLanguages');
      expect(args).not.toContain('(en)');
    },
  );
});
