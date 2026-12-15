import fs from 'node:fs';
import path from 'node:path';

import {
  type PDFContext,
  PDFDict,
  PDFDocument,
  PDFName,
  type PDFRef,
  PDFStream,
} from 'pdf-lib';
import { assert, beforeEach, expect, it, onTestFinished, vi } from 'vitest';

import type { ReplaceFunction } from '../src/config/schema.js';
import { createBuiltinCmykConversionReplacement } from '../src/image-replacement.js';
import { Logger } from '../src/logger.js';
import {
  postProcessPDF,
  type SaveOption,
} from '../src/output/pdf-postprocess.js';

type LiteralObject = NonNullable<Parameters<PDFContext['stream']>[1]>;

let temporaryDir: string;

beforeEach(() => {
  const root = path.join(import.meta.dirname, '..', '.tmp');
  fs.mkdirSync(root, { recursive: true });
  temporaryDir = fs.mkdtempSync(path.join(root, 'tiling-pattern-image-'));
  onTestFinished(() =>
    fs.rmSync(temporaryDir, { recursive: true, force: true }),
  );
});

async function savePdf(
  input: PDFDocument,
  options: Partial<SaveOption>,
): Promise<PDFDocument> {
  const output = path.join(temporaryDir, 'output.pdf');
  await postProcessPDF({
    pdf: await input.save({ useObjectStreams: false }),
    output,
    preflight: undefined,
    preflightOption: [],
    image: 'vivliostyle/cli',
    cmyk: false,
    cmykMap: {},
    replaceImage: [],
    ...options,
  });
  return PDFDocument.load(fs.readFileSync(output), { updateMetadata: false });
}

function rgbImage(input: PDFDocument): PDFRef {
  return input.context.register(
    input.context.stream(new Uint8Array([255, 0, 0]), {
      Type: 'XObject',
      Subtype: 'Image',
      Width: 1,
      Height: 1,
      ColorSpace: 'DeviceRGB',
      BitsPerComponent: 8,
    }),
  );
}

function tilingPattern(input: PDFDocument, resources: LiteralObject): PDFRef {
  return input.context.register(
    input.context.stream('', {
      PatternType: 1,
      PaintType: 1,
      TilingType: 1,
      BBox: [0, 0, 10, 10],
      XStep: 10,
      YStep: 10,
      Resources: resources,
    }),
  );
}

function formXObject(input: PDFDocument, resources: LiteralObject): PDFRef {
  return input.context.register(
    input.context.stream('', {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: [0, 0, 10, 10],
      Resources: resources,
    }),
  );
}

function setResources(
  input: PDFDocument,
  pageIndex: number,
  resources: LiteralObject,
): void {
  input
    .getPage(pageIndex)
    .node.set(PDFName.of('Resources'), input.context.obj(resources));
}

function type3Font(input: PDFDocument, resources: LiteralObject): PDFRef {
  return input.context.register(
    input.context.obj({
      Type: 'Font',
      Subtype: 'Type3',
      FontBBox: [0, 0, 10, 10],
      FontMatrix: [0.1, 0, 0, 0.1, 0, 0],
      CharProcs: {},
      Encoding: { Type: 'Encoding', Differences: [] },
      FirstChar: 0,
      LastChar: 0,
      Widths: [0],
      Resources: resources,
    }),
  );
}

function imageColorSpace(document: PDFDocument, owner: PDFRef): string {
  const object = document.context.lookup(owner);
  const dictionary = object instanceof PDFStream ? object.dict : object;
  assert(dictionary instanceof PDFDict);
  return dictionary
    .lookup(PDFName.of('Resources'), PDFDict)
    .lookup(PDFName.of('XObject'), PDFDict)
    .lookup(PDFName.of('X0'), PDFStream)
    .dict.get(PDFName.of('ColorSpace'))!
    .toString();
}

const convertToCmyk = {
  imageConversion: createBuiltinCmykConversionReplacement(),
  label: '[function#0]',
};

function countingReplacement(): {
  calls: () => number;
  replaceImage: SaveOption['replaceImage'];
} {
  const replaceFunction = vi.fn<ReplaceFunction>(() => null);
  return {
    calls: () => replaceFunction.mock.calls.length,
    replaceImage: [{ replaceFunction, label: '[function#0]' }],
  };
}

it('replaces an image that a tiling pattern of a page uses', async () => {
  const input = await PDFDocument.create();
  input.addPage([100, 100]);
  const pattern = tilingPattern(input, { XObject: { X0: rgbImage(input) } });
  setResources(input, 0, { Pattern: { T0: pattern } });

  const output = await savePdf(input, { replaceImage: [convertToCmyk] });

  expect(imageColorSpace(output, pattern)).toBe('/DeviceCMYK');
});

it('replaces images that tiling patterns inside a form XObject and inside another tiling pattern use', async () => {
  const input = await PDFDocument.create();
  input.addPage([100, 100]);
  const inForm = tilingPattern(input, { XObject: { X0: rgbImage(input) } });
  const inPattern = tilingPattern(input, { XObject: { X0: rgbImage(input) } });
  setResources(input, 0, {
    XObject: { F0: formXObject(input, { Pattern: { T0: inForm } }) },
    Pattern: { T0: tilingPattern(input, { Pattern: { T0: inPattern } }) },
  });

  const output = await savePdf(input, { replaceImage: [convertToCmyk] });

  expect({
    inForm: imageColorSpace(output, inForm),
    inPattern: imageColorSpace(output, inPattern),
  }).toEqual({ inForm: '/DeviceCMYK', inPattern: '/DeviceCMYK' });
});

it('replaces images where a Type 3 font uses a tiling pattern and where a tiling pattern uses a Type 3 font', async () => {
  const input = await PDFDocument.create();
  input.addPage([100, 100]);
  const patternInFont = tilingPattern(input, {
    XObject: { X0: rgbImage(input) },
  });
  const fontInPattern = type3Font(input, { XObject: { X0: rgbImage(input) } });
  setResources(input, 0, {
    Font: { F0: type3Font(input, { Pattern: { T0: patternInFont } }) },
    Pattern: { T0: tilingPattern(input, { Font: { F0: fontInPattern } }) },
  });

  const output = await savePdf(input, { replaceImage: [convertToCmyk] });

  expect({
    patternInFont: imageColorSpace(output, patternInFont),
    fontInPattern: imageColorSpace(output, fontInPattern),
  }).toEqual({ patternInFont: '/DeviceCMYK', fontInPattern: '/DeviceCMYK' });
});

it('replaces an image inside a form XObject that a tiling pattern uses', async () => {
  const input = await PDFDocument.create();
  input.addPage([100, 100]);
  const form = formXObject(input, { XObject: { X0: rgbImage(input) } });
  setResources(input, 0, {
    Pattern: { T0: tilingPattern(input, { XObject: { F0: form } }) },
  });

  const output = await savePdf(input, { replaceImage: [convertToCmyk] });

  expect(imageColorSpace(output, form)).toBe('/DeviceCMYK');
});

it('offers the image of a tiling pattern shared by two pages for replacement once', async () => {
  const input = await PDFDocument.create();
  input.addPage([100, 100]);
  input.addPage([100, 100]);
  const pattern = tilingPattern(input, { XObject: { X0: rgbImage(input) } });
  setResources(input, 0, { Pattern: { T0: pattern } });
  setResources(input, 1, { Pattern: { T0: pattern } });
  const replacement = countingReplacement();

  await savePdf(input, { replaceImage: replacement.replaceImage });

  expect(replacement.calls()).toBe(1);
});

it('offers the image of a tiling pattern whose resources refer back to the pattern once', async () => {
  const input = await PDFDocument.create();
  input.addPage([100, 100]);
  const pattern = tilingPattern(input, { XObject: { X0: rgbImage(input) } });
  input.context
    .lookup(pattern, PDFStream)
    .dict.lookup(PDFName.of('Resources'), PDFDict)
    .set(PDFName.of('Pattern'), input.context.obj({ T0: pattern }));
  setResources(input, 0, { Pattern: { T0: pattern } });
  const replacement = countingReplacement();

  await savePdf(input, { replaceImage: replacement.replaceImage });

  expect(replacement.calls()).toBe(1);
});

it('reports an image of a tiling pattern whose color space is incompatible with Device CMYK', async () => {
  const warn = vi.spyOn(Logger, 'logWarn').mockImplementation(() => {});
  onTestFinished(() => warn.mockRestore());
  const input = await PDFDocument.create();
  input.addPage([100, 100]);
  setResources(input, 0, {
    Pattern: {
      T0: tilingPattern(input, { XObject: { X0: rgbImage(input) } }),
    },
  });

  await savePdf(input, {
    cmyk: {
      ifUnmappedColorsFound: 'ignore',
      ifIncompatibleImagesFound: 'warn',
      experimentalIfIncompatibleShadingsFound: 'ignore',
      overrideMap: [],
      reserveMap: [],
      fallback: undefined,
      mapOutput: undefined,
    },
  });

  expect(warn.mock.calls.map(([message]) => String(message))).toEqual([
    expect.stringContaining('Image color space is incompatible'),
  ]);
});

it('leaves a shading pattern beside a tiling pattern as it is', async () => {
  const input = await PDFDocument.create();
  input.addPage([100, 100]);
  const shadingPattern = input.context.register(
    input.context.obj({
      PatternType: 2,
      Shading: {
        ShadingType: 2,
        ColorSpace: 'DeviceRGB',
        Coords: [0, 0, 100, 0],
        Function: { FunctionType: 2, Domain: [0, 1], N: 1 },
      },
    }),
  );
  const pattern = tilingPattern(input, { XObject: { X0: rgbImage(input) } });
  setResources(input, 0, { Pattern: { P0: shadingPattern, T0: pattern } });
  const before = input.context.lookup(shadingPattern, PDFDict).toString();

  const output = await savePdf(input, { replaceImage: [convertToCmyk] });

  expect({
    shadingPattern: output.context.lookup(shadingPattern, PDFDict).toString(),
    image: imageColorSpace(output, pattern),
  }).toEqual({ shadingPattern: before, image: '/DeviceCMYK' });
});
