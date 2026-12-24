import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { PDFDocument, PDFName } from 'pdf-lib';
import { expect, it, vi } from 'vitest';

import type { CmykConfig } from '../src/config/resolve.js';
import type { CmykConvertFunction } from '../src/config/schema.js';
import {
  createBuiltinCmykConversion,
  createBuiltinGrayConversion,
  createIccConversion,
} from '../src/image-replacement.js';
import { Logger } from '../src/logger.js';
import { postProcessPDF } from '../src/output/pdf-postprocess.js';

const fixturesDir = path.join(import.meta.dirname, 'fixtures', 'cmyk');
const temporaryDir = path.join(import.meta.dirname, '..', '.tmp');

function cmykConfig(overrides: Partial<CmykConfig> = {}): CmykConfig {
  return {
    ifUnmappedColorsFound: 'warn',
    ifIncompatibleImagesFound: 'warn',
    overrideMap: [],
    reserveMap: [],
    fallback: undefined,
    mapOutput: undefined,
    ...overrides,
  };
}

async function runSave(
  pdf: Uint8Array,
  cmyk: CmykConfig | false,
): Promise<{ error: Error | null; written: boolean; warnings: string[] }> {
  fs.mkdirSync(temporaryDir, { recursive: true });
  const output = path.join(temporaryDir, `cmyk-check-${randomUUID()}.pdf`);
  const warning = vi.spyOn(Logger, 'logWarn').mockImplementation(() => {});
  let error: Error | null = null;

  try {
    await postProcessPDF({
      pdf,
      output,
      preflight: undefined,
      preflightOption: [],
      image: '',
      cmyk,
      cmykMap: {},
      replaceImage: [],
    });
  } catch (cause) {
    error = cause instanceof Error ? cause : new Error(String(cause));
  }

  const warnings = warning.mock.calls.flat().map(String);
  warning.mockRestore();
  const written = fs.existsSync(output);
  fs.rmSync(output, { force: true });
  return { error, written, warnings };
}

it('warns about unmapped colors and incompatible images by default', async () => {
  const pdf = fs.readFileSync(path.join(fixturesDir, 'image.pdf'));

  const result = await runSave(pdf, cmykConfig());

  expect(result.error).toBeNull();
  expect(result.written).toBe(true);
  expect(result.warnings).toContainEqual(
    expect.stringContaining('RGB color not mapped to CMYK'),
  );
  expect(result.warnings).toContainEqual(
    expect.stringContaining('incompatible with Device CMYK'),
  );
});

it('fails before writing when an incompatible image is found', async () => {
  const pdf = fs.readFileSync(path.join(fixturesDir, 'image.pdf'));

  const result = await runSave(
    pdf,
    cmykConfig({ ifIncompatibleImagesFound: 'error' }),
  );

  expect(result.error?.message).toContain(
    'image(s) incompatible with Device CMYK color',
  );
  expect(result.written).toBe(false);
});

it('fails before writing when an unmapped color is found', async () => {
  const pdf = fs.readFileSync(path.join(fixturesDir, 'text.pdf'));

  const result = await runSave(
    pdf,
    cmykConfig({
      ifUnmappedColorsFound: 'error',
      ifIncompatibleImagesFound: 'ignore',
    }),
  );

  expect(result.error?.message).toContain('RGB color(s) not mapped to CMYK');
  expect(result.written).toBe(false);
  expect(result.warnings).toContainEqual(
    expect.stringContaining('RGB color not mapped to CMYK'),
  );
});

it('uses cmyk fallback before reporting an unmapped color', async () => {
  const pdf = fs.readFileSync(path.join(fixturesDir, 'text.pdf'));
  const fallback = vi.fn<CmykConvertFunction>(() => ({
    c: 0,
    m: 0,
    y: 0,
    k: 10000,
  }));

  const result = await runSave(
    pdf,
    cmykConfig({
      fallback,
      ifUnmappedColorsFound: 'error',
      ifIncompatibleImagesFound: 'ignore',
    }),
  );

  expect(result.error).toBeNull();
  expect(result.written).toBe(true);
  expect(result.warnings).toEqual([]);
  expect(fallback).toHaveBeenCalled();
});

it('fails without writing when cmyk fallback throws', async () => {
  const pdf = fs.readFileSync(path.join(fixturesDir, 'text.pdf'));
  const fallback = vi.fn<CmykConvertFunction>(() => {
    throw new Error('fallback failed');
  });

  const result = await runSave(
    pdf,
    cmykConfig({
      fallback,
      ifIncompatibleImagesFound: 'ignore',
    }),
  );

  expect(result.error?.message).toContain('fallback failed');
  expect(result.written).toBe(false);
});

it.each([
  createBuiltinCmykConversion(),
  createBuiltinGrayConversion(),
  createIccConversion({ outputProfile: path.join(fixturesDir, 'ps_cmyk.icc') }),
  createIccConversion({ outputProfile: path.join(fixturesDir, 'ps_gray.icc') }),
])('uses a factory-created cmyk fallback: %j', async (fallback) => {
  const pdf = fs.readFileSync(path.join(fixturesDir, 'text.pdf'));

  const result = await runSave(
    pdf,
    cmykConfig({
      fallback,
      ifUnmappedColorsFound: 'error',
      ifIncompatibleImagesFound: 'ignore',
    }),
  );

  expect(result.error).toBeNull();
  expect(result.written).toBe(true);
  expect(result.warnings).toEqual([]);
});

it.each([
  createBuiltinCmykConversion({
    inputProfile: path.join(fixturesDir, 'missing.icc'),
  }),
  createIccConversion({ outputProfile: path.join(fixturesDir, 'missing.icc') }),
])(
  'fails without writing when a fallback profile is missing: %j',
  async (fallback) => {
    const pdf = fs.readFileSync(path.join(fixturesDir, 'text.pdf'));

    const result = await runSave(pdf, cmykConfig({ fallback }));

    expect(result.error?.message).toContain('missing.icc');
    expect(result.written).toBe(false);
  },
);

it('combines color and image failures', async () => {
  const pdf = fs.readFileSync(path.join(fixturesDir, 'image.pdf'));

  const result = await runSave(
    pdf,
    cmykConfig({
      ifUnmappedColorsFound: 'error',
      ifIncompatibleImagesFound: 'error',
    }),
  );

  expect(result.error?.message).toMatch(
    /RGB color\(s\) not mapped to CMYK; .*image\(s\) incompatible with Device CMYK/v,
  );
  expect(result.written).toBe(false);
});

it('skips both checks when configured to ignore them', async () => {
  const pdf = fs.readFileSync(path.join(fixturesDir, 'image.pdf'));

  const result = await runSave(
    pdf,
    cmykConfig({
      ifUnmappedColorsFound: 'ignore',
      ifIncompatibleImagesFound: 'ignore',
    }),
  );

  expect(result.error).toBeNull();
  expect(result.written).toBe(true);
  expect(result.warnings).toEqual([]);
});

it('writes the color map before reporting unmapped color errors', async () => {
  const pdf = fs.readFileSync(path.join(fixturesDir, 'text.pdf'));
  fs.mkdirSync(temporaryDir, { recursive: true });
  const mapOutput = path.join(temporaryDir, `cmyk-map-${randomUUID()}.json`);

  try {
    const result = await runSave(
      pdf,
      cmykConfig({
        ifUnmappedColorsFound: 'error',
        ifIncompatibleImagesFound: 'ignore',
        overrideMap: [
          [
            { r: 10000, g: 0, b: 0 },
            { c: 0, m: 10000, y: 10000, k: 0 },
          ],
        ],
        mapOutput,
      }),
    );

    expect(result.error?.message).toContain('RGB color(s) not mapped to CMYK');
    expect(JSON.parse(fs.readFileSync(mapOutput, 'utf8'))).toEqual({
      '[10000,0,0]': { c: 0, m: 10000, y: 10000, k: 0 },
    });
  } finally {
    fs.rmSync(mapOutput, { force: true });
  }
});

it('skips image compatibility checks when CMYK processing is disabled', async () => {
  const pdf = fs.readFileSync(path.join(fixturesDir, 'image.pdf'));

  const result = await runSave(pdf, false);

  expect(result.error).toBeNull();
  expect(result.written).toBe(true);
  expect(result.warnings).toEqual([]);
});

async function saveShadingAndReadColorSpace(
  cmyk: CmykConfig | false,
): Promise<unknown> {
  const source = await PDFDocument.create();
  source.addPage([200, 200]).node.set(
    PDFName.of('Resources'),
    source.context.obj({
      Pattern: {
        P1: {
          Type: 'Pattern',
          PatternType: 2,
          Shading: {
            ShadingType: 2,
            ColorSpace: 'DeviceRGB',
            Coords: [0, 0, 100, 0],
            Function: {
              FunctionType: 2,
              Domain: [0, 1],
              C0: [1, 1, 1],
              C1: [0, 1, 1],
              N: 1,
            },
          },
        },
      },
    }),
  );
  fs.mkdirSync(temporaryDir, { recursive: true });
  const output = path.join(temporaryDir, `cmyk-shading-${randomUUID()}.pdf`);

  try {
    await postProcessPDF({
      pdf: await source.save(),
      output,
      preflight: undefined,
      preflightOption: [],
      image: '',
      cmyk,
      cmykMap: { '[10000,10000,10000]': { c: 0, m: 0, y: 0, k: 0 } },
      replaceImage: [],
    });
    const mupdf = await import('mupdf');
    const document = mupdf.PDFDocument.openDocument(
      fs.readFileSync(output),
      'application/pdf',
    ) as import('mupdf').PDFDocument;
    const page = document.loadPage(0);
    const colorSpace: unknown = page
      .getObject()
      .get('Resources', 'Pattern', 'P1', 'Shading', 'ColorSpace')
      .asJS();
    page.destroy();
    document.destroy();
    return colorSpace;
  } finally {
    fs.rmSync(output, { force: true });
  }
}

it('converts shadings with the color map and the override map', async () => {
  const colorSpace = await saveShadingAndReadColorSpace(
    cmykConfig({
      overrideMap: [
        [
          { r: 0, g: 10000, b: 10000 },
          { c: 10000, m: 0, y: 0, k: 0 },
        ],
      ],
    }),
  );

  expect(colorSpace).toBe('DeviceCMYK');
});

it('leaves shadings unchanged when CMYK processing is disabled', async () => {
  const colorSpace = await saveShadingAndReadColorSpace(false);

  expect(colorSpace).toBe('DeviceRGB');
});
