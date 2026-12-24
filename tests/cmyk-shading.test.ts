import { type PDFContext, PDFDocument, PDFName, type PDFObject } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';

import type { CmykConvertFunction } from '../src/config/schema.js';
import type { CmykMap } from '../src/global-viewer.js';
import { Logger } from '../src/logger.js';
import { createCmykColorHook } from '../src/output/cmyk.js';
import { editPdf } from '../src/output/pdf-visitor.js';

type PdfLiteralObject = NonNullable<Parameters<PDFContext['stream']>[1]>;

const signal = AbortSignal.any([]);

const white = [1, 1, 1];
const cyan = [0, 1, 1];
const black = [0, 0, 0];
const whiteCyanBlackMap: CmykMap = {
  '[10000,10000,10000]': { c: 0, m: 0, y: 0, k: 0 },
  '[0,10000,10000]': { c: 10000, m: 0, y: 0, k: 0 },
  '[0,0,0]': { c: 0, m: 0, y: 0, k: 10000 },
};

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

async function readFromPageResources(
  pdf: Uint8Array,
  ...path: string[]
): Promise<unknown> {
  const mupdf = await import('mupdf');
  const document = mupdf.PDFDocument.openDocument(
    pdf,
    'application/pdf',
  ) as import('mupdf').PDFDocument;
  const page = document.loadPage(0);
  const result: unknown = page
    .getObject()
    .get('Resources', ...path)
    .asJS({});
  page.destroy();
  document.destroy();
  return result;
}

function readShading(pdf: Uint8Array, patternName = 'P1'): Promise<unknown> {
  return readFromPageResources(pdf, 'Pattern', patternName, 'Shading');
}

describe('createCmykColorHook for shadings', () => {
  it('converts a shading whose two stops are in the color map', async () => {
    const input = await createPdfWithShading(
      axialShading(exponentialFunction(white, cyan)),
    );
    const failures: string[] = [];

    const output = await convertShadings(input, { failures });

    expect(failures).toEqual([]);
    expect(await readShading(output)).toEqual({
      ShadingType: 2,
      ColorSpace: 'DeviceCMYK',
      Coords: [0, 0, 100, 0],
      Function: {
        FunctionType: 2,
        Domain: [0, 1],
        C0: [0, 0, 0, 0],
        C1: [1, 0, 0, 0],
        N: 1,
      },
      Extend: [true, true],
    });
  });

  it('looks up a stop by its value rounded to four decimal places', async () => {
    const input = await createPdfWithShading(
      axialShading(exponentialFunction([0.1234, 0.5678, 0.9012], white)),
    );

    const output = await convertShadings(input, {
      colorMap: {
        '[1234,5678,9012]': { c: 5000, m: 2500, y: 0, k: 0 },
        '[10000,10000,10000]': { c: 0, m: 0, y: 0, k: 0 },
      },
    });

    expect(await readShading(output)).toMatchObject({
      ColorSpace: 'DeviceCMYK',
      Function: { C0: [0.5, 0.25, 0, 0], C1: [0, 0, 0, 0] },
    });
  });

  it('converts every function stitched together for three or more stops', async () => {
    const input = await createPdfWithShading(
      axialShading(
        stitchingFunction([
          exponentialFunction(white, cyan),
          exponentialFunction(cyan, black),
        ]),
      ),
    );

    const output = await convertShadings(input);

    expect(await readShading(output)).toMatchObject({
      ColorSpace: 'DeviceCMYK',
      Function: {
        FunctionType: 3,
        Domain: [0, 1],
        Bounds: [0.5],
        Encode: [0, 1, 0, 1],
        Functions: [
          {
            FunctionType: 2,
            Domain: [0, 1],
            C0: [0, 0, 0, 0],
            C1: [1, 0, 0, 0],
            N: 1,
          },
          {
            FunctionType: 2,
            Domain: [0, 1],
            C0: [1, 0, 0, 0],
            C1: [0, 0, 0, 1],
            N: 1,
          },
        ],
      },
    });
  });

  it('converts stitching functions nested in one another', async () => {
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
          { C0: [0, 0, 0, 0], C1: [1, 0, 0, 0] },
          {
            Functions: [
              { C0: [1, 0, 0, 0], C1: [0, 0, 0, 1] },
              { C0: [0, 0, 0, 1], C1: [0, 0, 0, 0] },
            ],
          },
        ],
      },
    });
  });

  it('leaves a shading unchanged when one of its stops is not converted', async () => {
    const input = await createPdfWithShading(
      axialShading(
        stitchingFunction([
          exponentialFunction(white, cyan),
          exponentialFunction(cyan, [1, 0, 0]),
        ]),
      ),
    );

    const output = await convertShadings(input);

    expect(await readShading(output)).toEqual(await readShading(input));
  });

  it('converts a stop that is not in the color map with the fallback', async () => {
    const input = await createPdfWithShading(
      axialShading(exponentialFunction(white, [1, 0, 0])),
    );

    const fallback = vi.fn<CmykConvertFunction>(() => ({
      c: 0,
      m: 10000,
      y: 10000,
      k: 0,
    }));

    const output = await convertShadings(input, { fallback });

    expect(await readShading(output)).toMatchObject({
      ColorSpace: 'DeviceCMYK',
      Function: { C0: [0, 0, 0, 0], C1: [0, 1, 1, 0] },
    });
    expect(fallback.mock.calls).toEqual([[{ r: 10000, g: 0, b: 0 }]]);
  });

  it('leaves a shading unchanged when the fallback returns null for one of its stops', async () => {
    const input = await createPdfWithShading(
      axialShading(exponentialFunction(white, [1, 0, 0])),
    );

    const output = await convertShadings(input, { fallback: () => null });

    expect(await readShading(output)).toEqual(await readShading(input));
  });

  it('leaves a shading unchanged when one of its stops is outside the range of 0 to 1', async () => {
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

  it('reports every color of a shading that is not converted', async () => {
    const input = await createPdfWithShading({
      ...axialShading(
        stitchingFunction([
          exponentialFunction([1, 0, 0], cyan),
          exponentialFunction(cyan, [0, 0, 1]),
        ]),
      ),
      Background: [0, 1, 0],
    });
    const warning = vi.spyOn(Logger, 'logWarn').mockImplementation(() => {});
    const failures: string[] = [];

    await convertShadings(input, { failures });

    expect(warning.mock.calls.flat()).toEqual([
      'RGB color not mapped to CMYK: {"r":0,"g":10000,"b":0}',
      'RGB color not mapped to CMYK: {"r":10000,"g":0,"b":0}',
      'RGB color not mapped to CMYK: {"r":0,"g":0,"b":10000}',
    ]);
    expect(failures).toEqual(['3 RGB color(s) not mapped to CMYK']);
    warning.mockRestore();
  });

  it('reports a color once when a content stream and a shading use it', async () => {
    const document = await PDFDocument.create();
    const page = document.addPage([200, 200]);
    page.node.set(
      PDFName.of('Contents'),
      document.context.register(document.context.stream('1 0 0 rg')),
    );
    page.node.set(
      PDFName.of('Resources'),
      document.context.obj({
        Pattern: {
          P1: shadingPattern(
            axialShading(exponentialFunction(white, [1, 0, 0])),
          ),
        },
      }),
    );
    const failures: string[] = [];

    await convertShadings(await document.save(), { failures });

    expect(failures).toEqual(['1 RGB color(s) not mapped to CMYK']);
  });

  it('does not report the colors of a shading that has a function of another type', async () => {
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

  it('leaves a shading with a PostScript calculator function unchanged', async () => {
    const document = await PDFDocument.create();
    addPageWithResources(document, {
      Pattern: {
        P1: shadingPattern({
          ShadingType: 1,
          ColorSpace: 'DeviceRGB',
          Function: document.context.register(
            document.context.stream('{pop pop 0 1 1}', {
              FunctionType: 4,
              Domain: [0, 1, 0, 1],
              Range: [0, 1, 0, 1, 0, 1],
            }),
          ),
        }),
      },
    });
    const input = await document.save();

    const output = await convertShadings(input);

    expect(await readShading(output)).toEqual(await readShading(input));
  });

  it('leaves a shading unchanged when one of its functions omits a stop', async () => {
    const input = await createPdfWithShading(
      axialShading({ FunctionType: 2, Domain: [0, 1], C0: white, N: 1 }),
    );

    const output = await convertShadings(input);

    expect(await readShading(output)).toEqual(await readShading(input));
  });

  it('leaves a shading unchanged when one of its stops has a component that is not a number', async () => {
    const input = await createPdfWithShading(
      axialShading({
        FunctionType: 2,
        Domain: [0, 1],
        C0: white,
        C1: ['None', 1, 1],
        N: 1,
      }),
    );

    const output = await convertShadings(input);

    expect(await readShading(output)).toEqual(await readShading(input));
  });

  it('leaves a shading with one function for each color component unchanged', async () => {
    const input = await createPdfWithShading({
      ShadingType: 2,
      ColorSpace: 'DeviceRGB',
      Coords: [0, 0, 100, 0],
      Function: [
        { FunctionType: 2, Domain: [0, 1], C0: [1], C1: [0], N: 1 },
        { FunctionType: 2, Domain: [0, 1], C0: [1], C1: [1], N: 1 },
        { FunctionType: 2, Domain: [0, 1], C0: [1], C1: [1], N: 1 },
      ],
    });

    const output = await convertShadings(input);

    expect(await readShading(output)).toEqual(await readShading(input));
  });

  it('leaves a shading unchanged when its stitching function has no Functions', async () => {
    const input = await createPdfWithShading(
      axialShading({
        FunctionType: 3,
        Domain: [0, 1],
        Bounds: [],
        Encode: [],
      }),
    );

    const output = await convertShadings(input);

    expect(await readShading(output)).toEqual(await readShading(input));
  });

  it('leaves a shading unchanged when one of its functions has a Range', async () => {
    const input = await createPdfWithShading(
      axialShading({
        ...exponentialFunction(white, cyan),
        Range: [0, 1, 0, 1, 0, 1],
      }),
    );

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
      Background: [0, 0, 0, 1],
      Function: { C0: [0, 0, 0, 0], C1: [1, 0, 0, 0] },
    });
  });

  it('leaves a shading unchanged when its Background is not converted', async () => {
    const input = await createPdfWithShading({
      ...axialShading(exponentialFunction(white, cyan)),
      Background: [1, 0, 0],
    });

    const output = await convertShadings(input);

    expect(await readShading(output)).toEqual(await readShading(input));
  });

  it('keeps a function as it is for a shading that shares it and is not converted', async () => {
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
      Function: { C0: [0, 0, 0, 0], C1: [1, 0, 0, 0] },
    });
    expect(await readShading(output, 'P2')).toEqual(
      await readShading(input, 'P2'),
    );
  });

  it('leaves the shading of a soft mask unchanged', async () => {
    const document = await PDFDocument.create();
    const softMaskGroup = document.context.register(
      document.context.stream('/Pattern cs /P2 scn 0 0 100 100 re f', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 100, 100],
        Group: { Type: 'Group', S: 'Transparency', CS: 'DeviceRGB', I: true },
        Resources: {
          Pattern: {
            P2: shadingPattern(axialShading(exponentialFunction(black, white))),
          },
        },
      }),
    );
    addPageWithResources(document, {
      Pattern: {
        P1: shadingPattern(axialShading(exponentialFunction(white, cyan))),
      },
      ExtGState: {
        G1: {
          Type: 'ExtGState',
          SMask: { Type: 'Mask', S: 'Luminosity', G: softMaskGroup },
        },
      },
    });
    const input = await document.save();
    const softMaskShadingPath = [
      'ExtGState',
      'G1',
      'SMask',
      'G',
      'Resources',
      'Pattern',
      'P2',
      'Shading',
    ];

    const output = await convertShadings(input);

    expect(await readShading(output)).toMatchObject({
      ColorSpace: 'DeviceCMYK',
    });
    expect(await readFromPageResources(output, ...softMaskShadingPath)).toEqual(
      await readFromPageResources(input, ...softMaskShadingPath),
    );
  });
});
