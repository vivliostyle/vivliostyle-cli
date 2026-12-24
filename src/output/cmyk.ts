import type * as mupdfType from 'mupdf';

import type { CmykConfig, RGBValue } from '../config/resolve.js';
import {
  type CmykConvertFunction,
  isValidCMYKValue,
} from '../config/schema.js';
import { disposable, disposableOrNull } from '../disposable.js';
import type { CMYKValue } from '../global-viewer.js';
import { createCmykConversionFunction } from '../image-replacement.js';
import { Logger } from '../logger.js';
import { tokenize, type OperatorToken } from './pdf-stream.js';
import type { PdfEditHook } from './pdf-visitor.js';

/**
 * `SRGBValue.MAX`
 * @see https://github.com/vivliostyle/vivliostyle.js/blob/master/packages/core/src/vivliostyle/cmyk-store.ts
 */
const SRGB_MAX = 10000;
/**
 * `CMYKValue.MAX`
 * @see https://github.com/vivliostyle/vivliostyle.js/blob/master/packages/core/src/vivliostyle/cmyk-store.ts
 */
const CMYK_MAX = 10000;

function createColorConverter(
  colorMap: ReadonlyMap<string, CMYKValue>,
  fallbackConfig: CmykConfig['fallback'],
): CmykConvertFunction {
  const fallback =
    typeof fallbackConfig === 'object'
      ? createCmykConversionFunction(fallbackConfig)
      : fallbackConfig;
  if (!fallback) {
    return (rgb) => colorMap.get(JSON.stringify([rgb.r, rgb.g, rgb.b])) ?? null;
  }

  return async (rgb) => {
    const key = JSON.stringify([rgb.r, rgb.g, rgb.b]);
    const mapped = colorMap.get(key);
    if (mapped !== undefined) {
      return mapped;
    }

    const converted = await fallback(rgb);
    if (converted !== null && !isValidCMYKValue(converted)) {
      throw new TypeError(
        `Invalid fallback conversion result: ${JSON.stringify(converted)}`,
      );
    }
    return converted;
  };
}

async function convertRgb(
  rgb: RGBValue,
  convert: CmykConvertFunction,
  unmappedColors: Set<string> | null,
): Promise<CMYKValue | null> {
  const isOutOfRange = [rgb.r, rgb.g, rgb.b].some(
    (channel) => channel < 0 || channel > SRGB_MAX,
  );
  const cmyk = isOutOfRange ? null : await convert(rgb);
  if (!cmyk) {
    unmappedColors?.add(JSON.stringify(rgb));
  }
  return cmyk;
}

/**
 * Convert RGB color operators to CMYK in a content stream
 */
async function convertColors(
  content: string,
  convert: CmykConvertFunction,
  unmappedColors: Set<string> | null,
): Promise<string> {
  const result: string[] = [];
  const pendingNumbers: { value: number; raw: string }[] = [];

  const flushPendingNumbers = () => {
    for (const num of pendingNumbers) {
      result.push(num.raw);
    }
    pendingNumbers.length = 0;
  };

  const convertRgbOperator = async (
    cmykOp: 'k' | 'K',
    token: OperatorToken,
  ): Promise<void> => {
    const b = pendingNumbers.pop();
    const g = pendingNumbers.pop();
    const r = pendingNumbers.pop();
    /* v8 ignore next 3 */
    if (!b || !g || !r) {
      throw new Error('Expected at least three pending numbers for RGB color');
    }
    flushPendingNumbers();

    const rgb: RGBValue = {
      r: Math.round(r.value * SRGB_MAX),
      g: Math.round(g.value * SRGB_MAX),
      b: Math.round(b.value * SRGB_MAX),
    };
    const cmyk = await convertRgb(rgb, convert, unmappedColors);

    if (!cmyk) {
      result.push(r.raw, g.raw, b.raw, token.raw);
      return;
    }
    const c = (cmyk.c / CMYK_MAX).toString();
    const m = (cmyk.m / CMYK_MAX).toString();
    const y = (cmyk.y / CMYK_MAX).toString();
    const k = (cmyk.k / CMYK_MAX).toString();
    result.push(`${c} ${m} ${y} ${k} ${cmykOp}`);
  };

  for (const token of tokenize(content)) {
    if (token.type === 'number') {
      pendingNumbers.push({ value: token.value, raw: token.raw });
    } else if (token.type === 'operator') {
      const op = token.value;

      // RGB color: r g b rg (non-stroking) or r g b RG (stroking)
      const cmykOp = op === 'rg' ? 'k' : op === 'RG' ? 'K' : null;
      if (cmykOp && pendingNumbers.length >= 3) {
        await convertRgbOperator(cmykOp, token);
      } else {
        flushPendingNumbers();
        result.push(token.raw);
      }
    } else {
      // Other token types - flush pending numbers and pass through
      flushPendingNumbers();
      result.push(token.raw);
    }
  }

  // Flush any remaining pending numbers
  flushPendingNumbers();

  return result.join(' ');
}

function readRgbColor(color: mupdfType.PDFObject): RGBValue | null {
  if (!color.isArray() || color.length !== 3) {
    return null;
  }
  const channels: number[] = [];
  for (let index = 0; index < color.length; index++) {
    using channel = disposable(color.get(index));
    if (!channel.isNumber()) {
      return null;
    }
    channels.push(Math.round(channel.asNumber() * SRGB_MAX));
  }
  const [r, g, b] = channels;
  return { r, g, b };
}

function cmykComponents(cmyk: CMYKValue): number[] {
  return [
    cmyk.c / CMYK_MAX,
    cmyk.m / CMYK_MAX,
    cmyk.y / CMYK_MAX,
    cmyk.k / CMYK_MAX,
  ];
}

type ShadingFunctionColors =
  | { fn: mupdfType.PDFObject; c0: RGBValue; c1: RGBValue }
  | { fn: mupdfType.PDFObject; stitched: ShadingFunctionColors[] };

function copyDictionary(
  document: mupdfType.PDFDocument,
  dictionary: mupdfType.PDFObject,
): mupdfType.PDFObject {
  const copy = document.newDictionary();
  dictionary.forEach((value, key) => {
    copy.put(key, value);
  });
  return copy;
}

function readFunctionColors(
  fn: mupdfType.PDFObject,
  enclosingFunctions: ReadonlySet<number>,
): ShadingFunctionColors | null {
  if (!fn.isDictionary()) {
    return null;
  }
  using functionType = disposable(fn.get('FunctionType'));
  const isExponential = functionType.asNumber() === 2;
  const isStitching = functionType.asNumber() === 3;
  using range = disposable(fn.get('Range'));
  if (!(isExponential || isStitching) || !range.isNull()) {
    return null;
  }

  if (isExponential) {
    using c0 = disposable(fn.get('C0'));
    using c1 = disposable(fn.get('C1'));
    const c0Color = readRgbColor(c0);
    const c1Color = readRgbColor(c1);
    return c0Color && c1Color ? { fn, c0: c0Color, c1: c1Color } : null;
  }

  const objectNumber = fn.asIndirect();
  if (enclosingFunctions.has(objectNumber)) {
    return null;
  }
  const enclosingStitchedFunctions = objectNumber
    ? new Set([...enclosingFunctions, objectNumber])
    : enclosingFunctions;
  using functions = disposable(fn.get('Functions'));
  if (!functions.isArray()) {
    return null;
  }
  const stitched: ShadingFunctionColors[] = [];
  for (let index = 0; index < functions.length; index++) {
    const colors = readFunctionColors(
      functions.get(index),
      enclosingStitchedFunctions,
    );
    if (!colors) {
      return null;
    }
    stitched.push(colors);
  }
  return { fn, stitched };
}

async function convertFunctionColors(
  document: mupdfType.PDFDocument,
  colors: ShadingFunctionColors,
  convertColor: (rgb: RGBValue) => Promise<CMYKValue | null>,
): Promise<mupdfType.PDFObject | null> {
  if ('stitched' in colors) {
    using convertedFunctions = disposable(document.newArray());
    for (const stitched of colors.stitched) {
      using convertedStitched = disposableOrNull(
        await convertFunctionColors(document, stitched, convertColor),
      );
      if (convertedStitched) {
        convertedFunctions.push(convertedStitched);
      }
    }
    if (convertedFunctions.length !== colors.stitched.length) {
      return null;
    }
    const converted = copyDictionary(document, colors.fn);
    converted.put('Functions', convertedFunctions);
    return converted;
  }

  const c0 = await convertColor(colors.c0);
  const c1 = await convertColor(colors.c1);
  if (!c0 || !c1) {
    return null;
  }
  const converted = copyDictionary(document, colors.fn);
  converted.put('C0', cmykComponents(c0));
  converted.put('C1', cmykComponents(c1));
  return converted;
}

async function convertShadingToCmyk(
  document: mupdfType.PDFDocument,
  shading: mupdfType.PDFObject,
  convertColor: (rgb: RGBValue) => Promise<CMYKValue | null>,
): Promise<void> {
  using colorSpace = disposable(shading.get('ColorSpace'));
  if (!colorSpace.isName() || colorSpace.asName() !== 'DeviceRGB') {
    return;
  }
  using fn = disposable(shading.get('Function'));
  const functionColors = readFunctionColors(fn, new Set());
  using background = disposable(shading.get('Background'));
  const backgroundColor = background.isNull()
    ? undefined
    : readRgbColor(background);
  if (!functionColors || backgroundColor === null) {
    return;
  }

  const convertedBackground =
    backgroundColor && (await convertColor(backgroundColor));
  using convertedFunction = disposableOrNull(
    await convertFunctionColors(document, functionColors, convertColor),
  );
  if (!convertedFunction || convertedBackground === null) {
    return;
  }

  using deviceCmyk = disposable(document.newName('DeviceCMYK'));
  shading.put('ColorSpace', deviceCmyk);
  shading.put('Function', convertedFunction);
  if (convertedBackground) {
    shading.put('Background', cmykComponents(convertedBackground));
  }
}

/**
 * Creates a hook that replaces RGB colors with the CMYK colors given by
 * `colorMap` or `fallback`, and reports the colors that neither converts as
 * `ifUnmappedColorsFound` directs.
 *
 * In a content stream, the hook replaces the colors that the `rg` and `RG`
 * operators set. It converts a DeviceRGB shading to DeviceCMYK when every
 * color of the shading is converted. The colors of a shading are its
 * `Background` and the `C0` and `C1` of its exponential interpolation
 * functions, which may be stitched together. A shading that has a color left
 * unconverted is left unchanged. A shading that has a function of another type
 * is left unchanged without its colors being reported.
 */
export function createCmykColorHook(
  colorMap: ReadonlyMap<string, CMYKValue>,
  fallback: CmykConfig['fallback'],
  ifUnmappedColorsFound: CmykConfig['ifUnmappedColorsFound'],
  failures: string[],
): PdfEditHook {
  const convert = createColorConverter(colorMap, fallback);
  const unmappedColors =
    ifUnmappedColorsFound === 'ignore' ? null : new Set<string>();
  return {
    async visit({ node, document }) {
      if (node.kind === 'shading') {
        await convertShadingToCmyk(document, node.object, (rgb) =>
          convertRgb(rgb, convert, unmappedColors),
        );
        return;
      }
      if (node.kind !== 'content-stream') {
        return;
      }
      const converted = await convertColors(
        node.read(),
        convert,
        unmappedColors,
      );
      node.write(converted);
    },
    afterVisit() {
      if (!unmappedColors) {
        return;
      }
      for (const color of unmappedColors) {
        Logger.logWarn(`RGB color not mapped to CMYK: ${color}`);
      }
      if (unmappedColors.size > 0 && ifUnmappedColorsFound === 'error') {
        failures.push(`${unmappedColors.size} RGB color(s) not mapped to CMYK`);
      }
    },
  };
}
