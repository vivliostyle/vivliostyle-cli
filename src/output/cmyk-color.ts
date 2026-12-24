import type * as mupdfType from 'mupdf';

import type { RGBValue } from '../config/resolve.js';
import { disposable } from '../disposable.js';
import type { CMYKValue } from '../global-viewer.js';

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

/**
 * Converts the RGB components of a PDF color, nominally in the range 0 to 1,
 * to an `RGBValue`. Components outside that range are not clamped.
 */
export function rgbFromComponents(r: number, g: number, b: number): RGBValue {
  // Skia rounds each color component to four decimal places, both in content
  // streams and in the functions of a shading.
  // https://source.chromium.org/chromium/chromium/src/+/refs/tags/160.0.8195.19:third_party/skia/src/pdf/SkPDFUtils.cpp;l=411-420
  // https://source.chromium.org/chromium/chromium/src/+/refs/tags/160.0.8195.19:third_party/skia/src/pdf/SkPDFGraphicStackState.cpp;l=17-25
  // https://source.chromium.org/chromium/chromium/src/+/refs/tags/160.0.8195.19:third_party/skia/src/pdf/SkPDFGradientShader.cpp;l=342-364
  return {
    r: Math.round(r * SRGB_MAX),
    g: Math.round(g * SRGB_MAX),
    b: Math.round(b * SRGB_MAX),
  };
}

/**
 * Reads a PDF array of three numbers as an RGB color. Returns `null` for any
 * other object.
 */
export function readRgbColor(color: mupdfType.PDFObject): RGBValue | null {
  if (!color.isArray() || color.length !== 3) {
    return null;
  }
  const components: number[] = [];
  for (let index = 0; index < color.length; index++) {
    using component = disposable(color.get(index));
    if (!component.isNumber()) {
      return null;
    }
    components.push(component.asNumber());
  }
  const [r, g, b] = components;
  return rgbFromComponents(r, g, b);
}

/**
 * Returns whether every channel is within the range that an `RGBValue` can
 * represent.
 */
export function isRgbInRange({ r, g, b }: RGBValue): boolean {
  return [r, g, b].every((channel) => channel >= 0 && channel <= SRGB_MAX);
}

/**
 * Converts a `CMYKValue` to the components of a PDF color in the range 0 to 1.
 */
export function cmykToComponents({
  c,
  m,
  y,
  k,
}: CMYKValue): [c: number, m: number, y: number, k: number] {
  return [c / CMYK_MAX, m / CMYK_MAX, y / CMYK_MAX, k / CMYK_MAX];
}
