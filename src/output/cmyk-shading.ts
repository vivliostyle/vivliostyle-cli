import type * as mupdfType from 'mupdf';

import type { RGBValue } from '../config/resolve.js';
import { disposable, disposableOrNull } from '../disposable.js';
import type { CMYKValue } from '../global-viewer.js';
import { cmykToComponents, readRgbColor } from './cmyk-color.js';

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

// Skia writes a linear, radial, or two-point conical gradient with a Type 2
// function for each pair of adjacent stops, and stitches those functions with
// a Type 3 function when there are more than two stops. This applies when the
// gradient does not repeat, has no perspective transform, and is not
// interpolated in premultiplied alpha. Blink requests premultiplied
// interpolation for CSS gradients, but Skia drops the request when every stop
// is opaque.
// https://source.chromium.org/chromium/chromium/src/+/refs/tags/160.0.8195.19:third_party/skia/src/pdf/SkPDFGradientShader.cpp;l=342-430
// https://source.chromium.org/chromium/chromium/src/+/refs/tags/160.0.8195.19:third_party/skia/src/pdf/SkPDFGradientShader.cpp;l=748-768
// https://source.chromium.org/chromium/chromium/src/+/refs/tags/160.0.8195.19:third_party/blink/renderer/core/css/css_gradient_value.cc;l=1453-1463
// https://source.chromium.org/chromium/chromium/src/+/refs/tags/160.0.8195.19:third_party/skia/src/pdf/SkPDFGradientShader.cpp;l=1068-1080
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
  converted.put('C0', cmykToComponents(c0));
  converted.put('C1', cmykToComponents(c1));
  return converted;
}

/**
 * Converts a DeviceRGB shading to DeviceCMYK in place when `convertColor`
 * converts all of its colors. The colors are read from the `Background` entry
 * and the `C0` and `C1` entries of the exponential interpolation functions,
 * which may be stitched together.
 *
 * If `convertColor` returns `null` for any color, the shading is left
 * unchanged. A shading that uses any other type of function is also left
 * unchanged, and `convertColor` is not called for its colors.
 */
export async function convertShadingToCmyk(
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
    shading.put('Background', cmykToComponents(convertedBackground));
  }
}
