import fs from 'node:fs';
import { pathToFileURL, URL } from 'node:url';

import type { Browser, Page } from 'puppeteer-core';
import terminalLink from 'terminal-link';
import upath from 'upath';
import { cyan, gray, green, red } from 'yoctocolors';

import { launchPreview, runBrowserOperationWithAbort } from '../browser.js';
import type {
  ParsedEntry,
  PdfOutput,
  ResolvedTaskConfig,
} from '../config/resolve.js';
import type { CmykMap, Meta, Payload, TOCItem } from '../global-viewer.js';
import { Logger } from '../logger.js';
import { getViewerFullUrl } from '../server.js';
import { pathEquals, toError } from '../util.js';
import type { PageSizeData } from './pdf-document.js';
import { postProcessPDF } from './pdf-postprocess.js';

export async function buildPDF({
  target,
  config,
  signal,
}: {
  target: PdfOutput;
  config: ResolvedTaskConfig;
  signal?: AbortSignal;
}): Promise<string | null> {
  Logger.logUpdate(`Launching PDF build environment`);

  const viewerFullUrl = await getViewerFullUrl(config);
  Logger.debug('viewerFullUrl', viewerFullUrl);

  let lastEntry: ParsedEntry | undefined;
  let paginationProgress: { pages: number; fraction: number } | undefined;
  let typesettingFinished = false;

  function stringifyEntry(entry: ParsedEntry) {
    const title = entry.title ? gray(entry.title) : '';
    const source = entry.source ?? entry.template;
    const fileLink = (file: string) => ({
      path: upath.relative(config.entryContextDir, file),
      href: pathToFileURL(file).href,
    });
    let input: { path: string; href: string } | undefined;
    if (source?.type === 'file') {
      input = fileLink(source.pathname);
    } else if (source) {
      // remote (uri) source
      input = { path: source.href, href: source.href };
    } else if ('coverImageSrc' in entry) {
      input = fileLink(entry.coverImageSrc);
    }
    if (!input) {
      // generated entry with no input (auto-generated TOC)
      return title;
    }
    const label = cyan(input.path);
    const link = terminalLink(label, input.href, { fallback: () => label });
    return title ? `${link} ${title}` : link;
  }

  function entryText() {
    return lastEntry ? stringifyEntry(lastEntry) : 'Building pages';
  }

  function renderBuildingText() {
    const base = entryText();
    if (!paginationProgress) {
      return base;
    }
    const percent = Math.min(
      100,
      Math.round(paginationProgress.fraction * 100),
    );
    const suffix = `(${paginationProgress.pages} pages, ${percent}%)`;
    return `${base} ${gray(suffix)}`;
  }

  function findEntryByHref(href: string): ParsedEntry | undefined {
    if (!URL.canParse(href)) {
      return;
    }
    const url = new URL(href);
    return config.entries.find((candidate) => {
      if (url.protocol === 'file:') {
        return pathEquals(candidate.target, decodeURI(url.pathname));
      }
      // Served documents are mounted under the base path (default: /vivliostyle)
      const basePrefix = `${config.base}/`;
      return (
        url.pathname.startsWith(basePrefix) &&
        pathEquals(
          upath.relative(config.workspaceDir, candidate.target),
          decodeURI(url.pathname.slice(basePrefix.length)),
        )
      );
    });
  }

  function handlePaginationProgress(
    pages: number,
    fraction: number,
    href?: string,
  ) {
    if (
      typesettingFinished ||
      !Number.isFinite(pages) ||
      !Number.isFinite(fraction)
    ) {
      return;
    }
    paginationProgress = { pages, fraction };

    const entry = href ? findEntryByHref(href) : undefined;
    if (entry && entry !== lastEntry) {
      if (lastEntry) {
        Logger.logInfo(stringifyEntry(lastEntry));
      }
      lastEntry = entry;
    }

    Logger.logUpdateProgress(renderBuildingText());
  }

  let startTime: number;
  const getRemainingTime = () => {
    const remainingTime = config.timeout - (Date.now() - startTime);
    if (remainingTime <= 0) {
      throw new Error('Typesetting process timed out');
    }
    return remainingTime;
  };

  const { browser, page, closeBrowser } = await launchPreview({
    mode: 'build',
    url: viewerFullUrl,
    signal,
    config,
    onBeforeBrowserOpen: () => {
      startTime = Date.now();
    },
    onBrowserOpen: () => {
      Logger.logUpdate('Building pages');
    },
    onPageOpen: async (openedPage) => {
      openedPage.on('pageerror', (error) => {
        Logger.logError(red(toError(error).message));
      });

      openedPage.on('console', (msg) => {
        switch (msg.type()) {
          case 'error':
            if (msg.location().url?.endsWith('/vivliostyle-viewer.js')) {
              Logger.logError(msg.text());
              throw new Error(msg.text());
            }
            return;
          case 'debug':
            if (/time slice/v.test(msg.text())) {
              return;
            }
            break;
          default:
            break;
        }
        if (msg.type() === 'error') {
          Logger.logVerbose(red('console.error()'), msg.text());
        } else {
          Logger.logVerbose(gray(`console.${msg.type()}()`), msg.text());
        }
      });

      openedPage.on('response', (response) => {
        Logger.debug(
          gray('viewer:response'),
          green(response.status().toString()),
          response.url(),
        );

        if (400 > response.status() && 200 <= response.status()) {
          return;
        }
        // file protocol doesn't have status code
        if (response.url().startsWith('file://') && response.ok()) {
          return;
        }

        Logger.logError(red(`${response.status()}`), response.url());
      });

      try {
        await openedPage.exposeFunction(
          '__vsCliReportPaginationProgress',
          handlePaginationProgress,
        );
        await openedPage.evaluateOnNewDocument(() => {
          /* v8 ignore start */
          let tick = 0;
          const timer = setInterval(() => {
            if (!window.coreViewer) {
              // Give up if the viewer never appears
              if (++tick > 600) {
                clearInterval(timer);
              }
              return;
            }
            clearInterval(timer);
            window.coreViewer.addListener('paginationprogress', (payload) => {
              // oxlint-disable-next-line no-underscore-dangle -- exposed function name prefixed to avoid page global collisions
              window.__vsCliReportPaginationProgress?.(
                payload.pages ?? 0,
                payload.fraction ?? 0,
                payload.href,
              );
            });
          }, 100);
          /* v8 ignore stop */
        });
      } catch (error) {
        Logger.debug('Failed to set up pagination progress reporting', error);
      }

      openedPage.setDefaultTimeout(getRemainingTime());
    },
  });

  const browserResult = await runBrowserOperationWithAbort({
    signal,
    closeBrowser,
    closeOnError: true,
    operation: async () => {
      const browserVersion = await browser.version();
      Logger.debug(green('success'), `browserVersion=${browserVersion}`);

      await page.waitForNetworkIdle({ signal });
      await page.waitForFunction(() => !!window.coreViewer, { signal });

      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- read the undocumented `protocol` field puppeteer-core sets on the browser
      const { protocol } = browser as Browser & {
        protocol: 'cdp' | 'webDriverBiDi';
      };
      await page.waitForFunction(
        /* v8 ignore next */
        () => window.coreViewer.readyState === 'complete',
        { polling: 1000, signal },
      );
      // Ignore progress dispatched after this point
      typesettingFinished = true;

      if (lastEntry) {
        Logger.logInfo(stringifyEntry(lastEntry));
      }

      const pageProgression = await page.evaluate((): 'ltr' | 'rtl' =>
        /* v8 ignore next 5 */
        document.querySelector<HTMLElement>('#vivliostyle-viewer-viewport')
          ?.dataset.vivliostylePageProgression === 'rtl'
          ? 'rtl'
          : 'ltr',
      );
      const viewerCoreVersion = await page.evaluate(() =>
        /* v8 ignore next 3 */
        document
          .querySelector('#vivliostyle-menu_settings .version')
          ?.textContent?.replace(/^.*?: (\d[\-+.\w]+).*$/v, '$1'),
      );
      const metadata = await loadMetadata(page);
      const toc = await loadTOC(page);
      const pageSizeData = await loadPageSizeData(page);
      const cmykMap = target.cmyk ? await loadCmykMap(page) : {};

      const remainTime = getRemainingTime();
      Logger.debug('Remaining timeout:', remainTime);

      Logger.logUpdate('Building PDF');

      // For Firefox WebDriver BiDi, explicitly set width and height
      // because page.pdf() doesn't support for the preferCSSPageSize option.
      // Use a sufficiently large value to accommodate user-defined page sizes.
      const dimensionSizeForWebDriverBiDi =
        Number.parseInt(process.env.VS_CLI_PDF_BUILD_PDF_PAGE_SIZE || '', 10) ||
        // 1000mm
        3780;
      const pdf = await page.pdf({
        margin: {
          top: 0,
          bottom: 0,
          right: 0,
          left: 0,
        },
        printBackground: true,
        tagged: true,
        // timeout: remainTime,
        ...(protocol === 'webDriverBiDi'
          ? {
              width: dimensionSizeForWebDriverBiDi,
              height: dimensionSizeForWebDriverBiDi,
            }
          : {
              preferCSSPageSize: true,
            }),
      });

      return {
        browserVersion,
        pageProgression,
        viewerCoreVersion,
        metadata,
        toc,
        pageSizeData,
        cmykMap,
        pdf,
      };
    },
  });

  await closeBrowser();
  signal?.throwIfAborted();

  Logger.logUpdate('Processing PDF');
  fs.mkdirSync(upath.dirname(target.path), { recursive: true });

  await postProcessPDF({
    pdf: browserResult.pdf,
    output: target.path,
    metadata: browserResult.metadata,
    metadataOptions: {
      pageProgression: browserResult.pageProgression,
      browserVersion: browserResult.browserVersion,
      viewerCoreVersion: browserResult.viewerCoreVersion,
      // If custom viewer is set and its version info is not available,
      // there is no guarantee that the default creator option is correct.
      disableCreatorOption: !!config.viewer && !browserResult.viewerCoreVersion,
    },
    tocItems: browserResult.toc,
    pageSizeData: browserResult.pageSizeData,
    preflight: target.preflight,
    preflightOption: target.preflightOption,
    image: config.image,
    cmyk: target.cmyk,
    cmykMap: browserResult.cmykMap,
    replaceImage: target.replaceImage,
    defaultRgbProfile: target.defaultRgbProfile,
    pdfx: target.pdfx,
    experimentalReplaceShading: target.experimentalReplaceShading,
    experimentalShadingListOutput: target.experimentalShadingListOutput,
    signal,
  });

  return target.path;
}

function loadMetadata(page: Page): Promise<Meta> {
  return page.evaluate(() => window.coreViewer.getMetadata());
}

// Show and hide the TOC in order to read its contents.
// Chromium needs to see the TOC links in the DOM to add
// the PDF destinations used during postprocessing.
function loadTOC(page: Page): Promise<TOCItem[]> {
  /* v8 ignore start */
  return page.evaluate(
    () =>
      new Promise<TOCItem[]>((resolve) => {
        function listener(payload: Payload) {
          if (payload.a !== 'toc') {
            return;
          }
          window.coreViewer.removeListener('done', listener);
          window.coreViewer.showTOC(false);
          resolve(window.coreViewer.getTOC());
        }
        window.coreViewer.addListener('done', listener);
        window.coreViewer.showTOC(true);
      }),
  );
  /* v8 ignore stop */
}

function loadPageSizeData(page: Page): Promise<PageSizeData[]> {
  /* v8 ignore start */
  return page.evaluate(() => {
    const sizeData: PageSizeData[] = [];
    const pageContainers = document.querySelectorAll<HTMLElement>(
      '#vivliostyle-viewer-viewport > div > div > div[data-vivliostyle-page-container]',
    );

    for (const pageContainer of pageContainers) {
      const bleedBox = pageContainer.querySelector<HTMLElement>(
        'div[data-vivliostyle-bleed-box]',
      );
      // data-vivliostyle-page-orientation, set by Vivliostyle.js on a page
      // with page-orientation (vivliostyle/vivliostyle.js#2292)
      const orientation = pageContainer.dataset.vivliostylePageOrientation;
      sizeData.push({
        mediaWidth: Number.parseFloat(pageContainer.style.width) * 0.75,
        mediaHeight: Number.parseFloat(pageContainer.style.height) * 0.75,
        bleedOffset: Number.parseFloat(bleedBox?.style.left ?? '') * 0.75,
        bleedSize: Number.parseFloat(bleedBox?.style.paddingLeft ?? '') * 0.75,
        ...(orientation === 'rotate-left' || orientation === 'rotate-right'
          ? { orientation }
          : {}),
      });
    }
    return sizeData;
  });
  /* v8 ignore stop */
}

function loadCmykMap(page: Page): Promise<CmykMap> {
  /* v8 ignore next 3 */
  return page.evaluate(() => window.coreViewer.getCmykMap?.() ?? {});
}
