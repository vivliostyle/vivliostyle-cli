import type { Browser, Page } from 'puppeteer-core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { PdfOutput, ResolvedTaskConfig } from '../src/config/resolve.js';

const mockedLaunchPreview = vi.hoisted(() =>
  vi.fn<typeof import('../src/browser.js').launchPreview>(),
);
const mockedGetViewerFullUrl = vi.hoisted(() => vi.fn<() => Promise<string>>());
const mockedPostProcessPDF = vi.hoisted(() => vi.fn<() => Promise<void>>());

vi.mock('../src/browser.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/browser.js')>()),
  launchPreview: mockedLaunchPreview,
}));

vi.mock('../src/server.js', () => ({
  getViewerFullUrl: mockedGetViewerFullUrl,
}));

vi.mock('../src/output/pdf-postprocess.js', () => ({
  postProcessPDF: mockedPostProcessPDF,
}));

import { buildPDF } from '../src/output/pdf.js';

const target = {
  format: 'pdf',
  path: '/tmp/output.pdf',
  renderMode: 'local',
  preflight: undefined,
  preflightOption: [],
  cmyk: false,
  replaceImage: [],
} satisfies PdfOutput;

const config = {
  entries: [],
  entryContextDir: '/tmp',
  workspaceDir: '/tmp',
  timeout: 10_000,
  viewer: undefined,
  image: undefined,
} as unknown as ResolvedTaskConfig;

function setupPdfBuild({
  startupTime,
  typesettingTime,
}: {
  startupTime: number;
  typesettingTime: number;
}) {
  const setDefaultTimeout = vi.fn<(timeout: number) => void>();
  const page = {
    on: vi.fn<() => void>(),
    exposeFunction: vi.fn<() => void>(),
    evaluateOnNewDocument: vi.fn<() => void>(),
    setDefaultTimeout,
    waitForNetworkIdle: vi.fn<() => void>(),
    waitForFunction: vi
      .fn<() => void>()
      .mockImplementationOnce(() => {})
      .mockImplementationOnce(() => {
        vi.advanceTimersByTime(typesettingTime);
      }),
    evaluate: vi
      .fn<() => Promise<unknown>>()
      .mockResolvedValueOnce('ltr')
      .mockResolvedValueOnce('2.43.0')
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]),
    pdf: vi.fn<() => Promise<Uint8Array>>(() =>
      Promise.resolve(new Uint8Array([1])),
    ),
  } as unknown as Page;
  const browser = {
    protocol: 'cdp',
    version: vi.fn<() => Promise<string>>(() =>
      Promise.resolve('Chrome/142.0.0.0'),
    ),
  } as unknown as Browser;
  const closeBrowser = vi.fn<() => Promise<void>>(async () => {});

  mockedLaunchPreview.mockImplementation(
    async ({ onBeforeBrowserOpen, onPageOpen }) => {
      onBeforeBrowserOpen?.();
      vi.advanceTimersByTime(startupTime);
      await onPageOpen?.(page, closeBrowser);
      return { browser, page, closeBrowser };
    },
  );

  return { setDefaultTimeout };
}

const build = () =>
  buildPDF({ target, config, signal: new AbortController().signal });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  mockedGetViewerFullUrl.mockResolvedValue('http://localhost:13000/viewer');
  mockedPostProcessPDF.mockResolvedValue();
});

afterEach(() => {
  vi.useRealTimers();
});

it('gives the page the time left after browser startup', async () => {
  const { setDefaultTimeout } = setupPdfBuild({
    startupTime: 9000,
    typesettingTime: 0,
  });

  await expect(build()).resolves.toBe(target.path);

  expect(setDefaultTimeout).toHaveBeenCalledWith(1000);
});

it('times out when browser startup uses up the timeout', async () => {
  const { setDefaultTimeout } = setupPdfBuild({
    startupTime: 10_000,
    typesettingTime: 0,
  });

  await expect(build()).rejects.toThrow('Typesetting process timed out');

  expect(setDefaultTimeout).not.toHaveBeenCalled();
});

it('counts browser startup against the time for typesetting', async () => {
  setupPdfBuild({ startupTime: 6000, typesettingTime: 5000 });

  await expect(build()).rejects.toThrow('Typesetting process timed out');

  expect(mockedPostProcessPDF).not.toHaveBeenCalled();
});

it('completes when browser startup and typesetting fit in the timeout', async () => {
  setupPdfBuild({ startupTime: 6000, typesettingTime: 3000 });

  await expect(build()).resolves.toBe(target.path);
});
