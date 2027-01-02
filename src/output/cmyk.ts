import type { CmykConfig, RGBValue } from '../config/resolve.js';
import {
  type CmykConvertFunction,
  isValidCMYKValue,
} from '../config/schema.js';
import type { CMYKValue } from '../global-viewer.js';
import { createCmykConversionFunction } from '../image-replacement.js';
import { Logger } from '../logger.js';
import {
  cmykToComponents,
  isRgbInRange,
  rgbFromComponents,
} from './cmyk-color.js';
import { convertShadingToCmyk } from './cmyk-shading.js';
import { tokenize, type OperatorToken } from './pdf-stream.js';
import type { PdfEditHook } from './pdf-visitor.js';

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
  const cmyk = isRgbInRange(rgb) ? await convert(rgb) : null;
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

    const rgb = rgbFromComponents(r.value, g.value, b.value);
    const cmyk = await convertRgb(rgb, convert, unmappedColors);

    if (!cmyk) {
      result.push(r.raw, g.raw, b.raw, token.raw);
      return;
    }
    result.push(...cmykToComponents(cmyk).map(String), cmykOp);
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

/**
 * Creates a hook that replaces RGB colors with the CMYK colors given by
 * `colorMap` or `fallback`. Colors that cannot be replaced are reported
 * according to `ifUnmappedColorsFound`.
 *
 * In a content stream, the hook replaces the colors set by the `rg` and `RG`
 * operators.
 *
 * The hook also converts a DeviceRGB shading to DeviceCMYK when all of its
 * colors can be replaced, as described in {@link convertShadingToCmyk}.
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
