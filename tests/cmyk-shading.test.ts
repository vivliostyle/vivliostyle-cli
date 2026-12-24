import fs from 'node:fs';
import path from 'node:path';

import { type PDFContext, PDFDocument, PDFName, type PDFObject } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';

import type { CmykConvertFunction } from '../src/config/schema.js';
import type { CmykMap } from '../src/global-viewer.js';
import { Logger } from '../src/logger.js';
import { createCmykColorHook } from '../src/output/cmyk.js';
import { editPdf } from '../src/output/pdf-visitor.js';

type PdfLiteralObject = NonNullable<Parameters<PDFContext['stream']>[1]>;

interface PageResources {
  Pattern: Record<string, { Shading: unknown }>;
  XObject: Record<string, { Resources: PageResources }>;
}

const signal = AbortSignal.any([]);

const fixturesDir = path.join(import.meta.dirname, 'fixtures', 'cmyk');
const gradientsPdf = fs.readFileSync(path.join(fixturesDir, 'gradients.pdf'));
const gradientNames = Array.from(
  fs
    .readFileSync(path.join(fixturesDir, 'gradients.html'), 'utf8')
    .matchAll(/<section\s+id="([^"]+)"/gv),
  ([, name]) => name,
);

const white = [1, 1, 1];
const cyan = [0, 1, 1];
const black = [0, 0, 0];
const whiteCyanBlackMap: CmykMap = {
  '[10000,10000,10000]': { c: 0, m: 0, y: 0, k: 0 },
  '[0,10000,10000]': { c: 10000, m: 0, y: 0, k: 0 },
  '[0,0,0]': { c: 0, m: 0, y: 0, k: 10000 },
};

const cmykWhite = [0, 0, 0, 0];
const cmykCyan = [1, 0, 0, 0];
const cmykBlack = [0, 0, 0, 1];

async function openPdf(
  pdf: Uint8Array,
): Promise<import('mupdf').PDFDocument & Disposable> {
  const mupdf = await import('mupdf');
  const document = mupdf.PDFDocument.openDocument(
    pdf,
    'application/pdf',
  ) as import('mupdf').PDFDocument;
  return Object.assign(document, {
    [Symbol.dispose]: () => {
      document.destroy();
    },
  });
}

async function readPageResources(pdf: Uint8Array): Promise<PageResources> {
  using document = await openPdf(pdf);
  return document
    .findPage(0)
    .get('Resources')
    .asJS({}) as unknown as PageResources;
}

async function readShading(pdf: Uint8Array, patternName = 'P1') {
  return (await readPageResources(pdf)).Pattern[patternName].Shading;
}

async function chromiumGradient(name: string): Promise<Uint8Array> {
  using document = await openPdf(gradientsPdf);
  expect(gradientNames).toHaveLength(document.countPages());
  expect(gradientNames).toContain(name);
  document.rearrangePages([gradientNames.indexOf(name)]);
  return Uint8Array.from(document.saveToBuffer('compress').asUint8Array());
}

function onlyShading({ Pattern }: PageResources): unknown {
  const patterns = Object.values(Pattern);
  expect(patterns).toHaveLength(1);
  return patterns[0].Shading;
}

async function readChromiumShading(pdf: Uint8Array): Promise<unknown> {
  return onlyShading(await readPageResources(pdf));
}

function convertShadings(
  pdf: Uint8Array,
  {
    colorMap = whiteCyanBlackMap,
    fallback,
    failures = [],
  }: {
    colorMap?: CmykMap;
    fallback?: CmykConvertFunction;
    failures?: string[];
  } = {},
): Promise<Uint8Array> {
  const hook = createCmykColorHook(
    new Map(Object.entries(colorMap)),
    fallback,
    'error',
    failures,
  );
  return editPdf(pdf, [hook], { signal });
}

describe('createCmykColorHook for gradients written by Chromium', () => {
  it.each([
    ['linear', { C0: cmykWhite, C1: cmykCyan }],
    [
      'three-stops',
      {
        Functions: [
          { C0: cmykWhite, C1: cmykCyan },
          { C0: cmykCyan, C1: cmykBlack },
        ],
      },
    ],
    [
      'hard-stop',
      {
        Functions: [
          { C0: cmykWhite, C1: cmykWhite },
          { C0: cmykWhite, C1: cmykCyan },
          { C0: cmykCyan, C1: cmykCyan },
        ],
      },
    ],
    ['radial', { C0: cmykWhite, C1: cmykCyan }],
    ['svg', { C0: cmykWhite, C1: cmykCyan }],
  ])('converts the %s gradient', async (name, expectedFunction) => {
    const failures: string[] = [];

    const output = await convertShadings(await chromiumGradient(name), {
      failures,
    });

    expect(failures).toEqual([]);
    expect(await readChromiumShading(output)).toMatchObject({
      ColorSpace: 'DeviceCMYK',
      Function: expectedFunction,
    });
  });

  it('changes only the color space and the colors', async () => {
    const input = await chromiumGradient('linear');

    const output = await convertShadings(input);

    const shading = (await readChromiumShading(input)) as {
      Function: Record<string, unknown>;
    };
    expect(await readChromiumShading(output)).toEqual({
      ...shading,
      ColorSpace: 'DeviceCMYK',
      Function: { ...shading.Function, C0: cmykWhite, C1: cmykCyan },
    });
  });

  it('converts a gradient in a form XObject', async () => {
    const output = await convertShadings(await chromiumGradient('opacity'));

    const [form] = Object.values((await readPageResources(output)).XObject);
    expect(onlyShading(form.Resources)).toMatchObject({
      ColorSpace: 'DeviceCMYK',
      Function: { C0: cmykWhite, C1: cmykCyan },
    });
  });

  it('looks up a stop by its value rounded to four decimal places', async () => {
    const output = await convertShadings(
      await chromiumGradient('four-decimal-places'),
      {
        colorMap: {
          ...whiteCyanBlackMap,
          '[1234,5678,9012]': { c: 5000, m: 2500, y: 0, k: 0 },
        },
      },
    );

    expect(await readChromiumShading(output)).toMatchObject({
      ColorSpace: 'DeviceCMYK',
      Function: { C0: [0.5, 0.25, 0, 0], C1: cmykWhite },
    });
  });

  it('leaves a gradient unchanged when a stop cannot be converted', async () => {
    const input = await chromiumGradient('unmapped-stop');

    const output = await convertShadings(input);

    expect(await readChromiumShading(output)).toEqual(
      await readChromiumShading(input),
    );
  });

  it('converts an unmapped stop with the fallback', async () => {
    const fallback = vi.fn<CmykConvertFunction>(() => ({
      c: 0,
      m: 10000,
      y: 10000,
      k: 0,
    }));

    const output = await convertShadings(
      await chromiumGradient('unmapped-stop'),
      { fallback },
    );

    expect(await readChromiumShading(output)).toMatchObject({
      ColorSpace: 'DeviceCMYK',
      Function: {
        Functions: [
          { C0: cmykWhite, C1: cmykCyan },
          { C0: cmykCyan, C1: [0, 1, 1, 0] },
        ],
      },
    });
    expect(fallback.mock.calls).toEqual([[{ r: 10000, g: 0, b: 0 }]]);
  });

  it('leaves a gradient unchanged when the fallback returns null for a stop', async () => {
    const input = await chromiumGradient('unmapped-stop');

    const output = await convertShadings(input, { fallback: () => null });

    expect(await readChromiumShading(output)).toEqual(
      await readChromiumShading(input),
    );
  });

  it('reports every gradient color that cannot be converted', async () => {
    const warning = vi.spyOn(Logger, 'logWarn').mockImplementation(() => {});
    const failures: string[] = [];

    await convertShadings(await chromiumGradient('unmapped-stop'), {
      colorMap: {
        '[10000,10000,10000]': { c: 0, m: 0, y: 0, k: 0 },
        '[0,0,0]': { c: 0, m: 0, y: 0, k: 10000 },
      },
      failures,
    });

    expect(warning.mock.calls.flat()).toEqual([
      'RGB color not mapped to CMYK: {"r":0,"g":10000,"b":10000}',
      'RGB color not mapped to CMYK: {"r":10000,"g":0,"b":0}',
    ]);
    expect(failures).toEqual(['2 RGB color(s) not mapped to CMYK']);
    warning.mockRestore();
  });

  it('reports a color once when a content stream and a gradient use it', async () => {
    const failures: string[] = [];

    await convertShadings(await chromiumGradient('solid-and-gradient'), {
      failures,
    });

    expect(failures).toEqual(['1 RGB color(s) not mapped to CMYK']);
  });

  it('reports the intermediate colors that Chromium calculates for a color hint', async () => {
    const input = await chromiumGradient('color-hint');
    const failures: string[] = [];

    const output = await convertShadings(input, { failures });

    expect(await readChromiumShading(output)).toEqual(
      await readChromiumShading(input),
    );
    expect(failures).toEqual(['9 RGB color(s) not mapped to CMYK']);
  });

  it.each(['repeating', 'conic', 'transparent'])(
    'leaves the %s gradient unchanged without reporting its colors',
    async (name) => {
      const input = await chromiumGradient(name);
      const failures: string[] = [];

      const output = await convertShadings(input, { failures });

      expect((await readPageResources(output)).Pattern).toEqual(
        (await readPageResources(input)).Pattern,
      );
      expect(failures).toEqual([]);
    },
  );
});

function exponentialFunction(c0: number[], c1: number[]): PdfLiteralObject {
  return { FunctionType: 2, Domain: [0, 1], C0: c0, C1: c1, N: 1 };
}

function stitchingFunction(
  functions: (PdfLiteralObject | PDFObject)[],
): PdfLiteralObject {
  return {
    FunctionType: 3,
    Domain: [0, 1],
    Bounds: [0.5],
    Encode: [0, 1, 0, 1],
    Functions: functions,
  };
}

function axialShading(fn: PdfLiteralObject | PDFObject): PdfLiteralObject {
  return {
    ShadingType: 2,
    ColorSpace: 'DeviceRGB',
    Coords: [0, 0, 100, 0],
    Function: fn,
    Extend: [true, true],
  };
}

function shadingPattern(shading: PdfLiteralObject): PdfLiteralObject {
  return { Type: 'Pattern', PatternType: 2, Shading: shading };
}

function addPageWithResources(
  document: PDFDocument,
  resources: PdfLiteralObject,
): void {
  document
    .addPage([200, 200])
    .node.set(PDFName.of('Resources'), document.context.obj(resources));
}

async function createPdfWithShading(
  shading: PdfLiteralObject,
): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  addPageWithResources(document, {
    Pattern: { P1: shadingPattern(shading) },
  });
  return document.save();
}

describe('createCmykColorHook for shadings that Chromium does not write', () => {
  it('converts nested stitching functions', async () => {
    const input = await createPdfWithShading(
      axialShading(
        stitchingFunction([
          exponentialFunction(white, cyan),
          stitchingFunction([
            exponentialFunction(cyan, black),
            exponentialFunction(black, white),
          ]),
        ]),
      ),
    );

    const output = await convertShadings(input);

    expect(await readShading(output)).toMatchObject({
      ColorSpace: 'DeviceCMYK',
      Function: {
        Functions: [
          { C0: cmykWhite, C1: cmykCyan },
          {
            Functions: [
              { C0: cmykCyan, C1: cmykBlack },
              { C0: cmykBlack, C1: cmykWhite },
            ],
          },
        ],
      },
    });
  });

  it('leaves a shading unchanged when a stop is outside the range 0 to 1', async () => {
    const input = await createPdfWithShading(
      axialShading(exponentialFunction(white, [1.5, 0, 0])),
    );
    const fallback = vi.fn<CmykConvertFunction>(() => ({
      c: 0,
      m: 0,
      y: 0,
      k: 0,
    }));
    const failures: string[] = [];

    const output = await convertShadings(input, { fallback, failures });

    expect(await readShading(output)).toEqual(await readShading(input));
    expect(fallback).not.toHaveBeenCalled();
    expect(failures).toEqual(['1 RGB color(s) not mapped to CMYK']);
  });

  it('does not report the colors of a shading that uses an unsupported function type', async () => {
    const document = await PDFDocument.create();
    addPageWithResources(document, {
      Pattern: {
        P1: shadingPattern(
          axialShading(
            stitchingFunction([
              exponentialFunction(white, [1, 0, 0]),
              document.context.register(
                document.context.stream('{pop 0 1 1}', {
                  FunctionType: 4,
                  Domain: [0, 1],
                  Range: [0, 1, 0, 1, 0, 1],
                }),
              ),
            ]),
          ),
        ),
      },
    });
    const input = await document.save();
    const failures: string[] = [];

    const output = await convertShadings(input, { failures });

    expect(await readShading(output)).toEqual(await readShading(input));
    expect(failures).toEqual([]);
  });

  it.each<[string, PdfLiteralObject]>([
    [
      'a function omits a stop',
      axialShading({ FunctionType: 2, Domain: [0, 1], C0: white, N: 1 }),
    ],
    [
      'a stop has a non-numeric component',
      axialShading({
        FunctionType: 2,
        Domain: [0, 1],
        C0: white,
        C1: ['None', 1, 1],
        N: 1,
      }),
    ],
    [
      'it has one function per color component',
      {
        ShadingType: 2,
        ColorSpace: 'DeviceRGB',
        Coords: [0, 0, 100, 0],
        Function: [
          { FunctionType: 2, Domain: [0, 1], C0: [1], C1: [0], N: 1 },
          { FunctionType: 2, Domain: [0, 1], C0: [1], C1: [1], N: 1 },
          { FunctionType: 2, Domain: [0, 1], C0: [1], C1: [1], N: 1 },
        ],
      },
    ],
    [
      'its stitching function has no Functions entry',
      axialShading({
        FunctionType: 3,
        Domain: [0, 1],
        Bounds: [],
        Encode: [],
      }),
    ],
    [
      'a function has a Range entry',
      axialShading({
        ...exponentialFunction(white, cyan),
        Range: [0, 1, 0, 1, 0, 1],
      }),
    ],
    [
      'its Background cannot be converted',
      {
        ...axialShading(exponentialFunction(white, cyan)),
        Background: [1, 0, 0],
      },
    ],
  ])('leaves a shading unchanged when %s', async (_, shading) => {
    const input = await createPdfWithShading(shading);

    const output = await convertShadings(input);

    expect(await readShading(output)).toEqual(await readShading(input));
  });

  it('leaves a shading unchanged when its stitching function contains itself', async () => {
    const document = await PDFDocument.create();
    const fn = document.context.obj(stitchingFunction([]));
    const fnReference = document.context.register(fn);
    fn.set(
      PDFName.of('Functions'),
      document.context.obj([exponentialFunction(white, cyan), fnReference]),
    );
    addPageWithResources(document, {
      Pattern: { P1: shadingPattern(axialShading(fnReference)) },
    });
    const input = await document.save();

    const output = await convertShadings(input);

    expect(await readShading(output)).toEqual(await readShading(input));
  });

  it('converts the Background along with the stops', async () => {
    const input = await createPdfWithShading({
      ...axialShading(exponentialFunction(white, cyan)),
      Background: black,
    });

    const output = await convertShadings(input);

    expect(await readShading(output)).toMatchObject({
      ColorSpace: 'DeviceCMYK',
      Background: cmykBlack,
      Function: { C0: cmykWhite, C1: cmykCyan },
    });
  });

  it('does not modify a function shared with an unconverted shading', async () => {
    const document = await PDFDocument.create();
    const fn = document.context.register(
      document.context.obj(exponentialFunction(white, cyan)),
    );
    addPageWithResources(document, {
      Pattern: {
        P1: shadingPattern(axialShading(fn)),
        P2: shadingPattern({
          ...axialShading(fn),
          ColorSpace: ['CalRGB', { WhitePoint: [0.9505, 1, 1.089] }],
        }),
      },
    });
    const input = await document.save();

    const output = await convertShadings(input);

    expect(await readShading(output, 'P1')).toMatchObject({
      ColorSpace: 'DeviceCMYK',
      Function: { C0: cmykWhite, C1: cmykCyan },
    });
    expect(await readShading(output, 'P2')).toEqual(
      await readShading(input, 'P2'),
    );
  });
});
