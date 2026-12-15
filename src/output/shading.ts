import fs from 'node:fs';

import type * as mupdfType from 'mupdf';
import upath from 'upath';
import * as v from 'valibot';

import type { CmykConfig } from '../config/resolve.js';
import {
  type FunctionBasedShadingFunction,
  type PaintedShading,
  PaintedShadingSchema,
  type Shading,
  type ShadingFunction,
  type ShadingReplacementPair,
  ShadingSchema,
  type ShadingSoftMask,
} from '../config/schema.js';
import { disposable } from '../disposable.js';
import { Logger } from '../logger.js';
import type { PdfEditHook } from './pdf-visitor.js';

const STREAM_STORAGE_KEYS = ['Length', 'Filter', 'DecodeParms', 'DL'];

interface KnownKeys {
  required: readonly string[];
  optional: readonly string[];
}

const FUNCTION_KEYS: Record<number, KnownKeys> = {
  2: {
    required: ['FunctionType', 'Domain', 'N'],
    optional: ['Range', 'C0', 'C1'],
  },
  3: {
    required: ['FunctionType', 'Domain', 'Functions', 'Bounds', 'Encode'],
    optional: ['Range'],
  },
  4: { required: ['FunctionType', 'Domain', 'Range'], optional: [] },
};

const SHADING_COMMON_OPTIONAL_KEYS = [
  'Background',
  'BBox',
  'AntiAlias',
  'Domain',
];

const SHADING_KEYS: Record<number, KnownKeys> = {
  1: {
    required: ['ShadingType', 'ColorSpace', 'Function'],
    optional: [...SHADING_COMMON_OPTIONAL_KEYS, 'Matrix'],
  },
  2: {
    required: ['ShadingType', 'ColorSpace', 'Function', 'Coords'],
    optional: [...SHADING_COMMON_OPTIONAL_KEYS, 'Extend'],
  },
  3: {
    required: ['ShadingType', 'ColorSpace', 'Function', 'Coords'],
    optional: [...SHADING_COMMON_OPTIONAL_KEYS, 'Extend'],
  },
};

function shortestSinglePrecisionDecimal(value: number): string {
  for (let precision = 1; precision <= 9; precision++) {
    const candidate = Number(value.toPrecision(precision));
    if (Math.fround(candidate) === Math.fround(value)) {
      return String(candidate);
    }
  }
  return String(value);
}

function withoutNegativeExponent(text: string): string {
  const parts =
    /^(?<sign>-?)(?<integer>\d)(?:\.(?<fraction>\d+))?e-(?<shift>\d+)$/v.exec(
      text,
    )?.groups;
  if (!parts) {
    return text;
  }
  const leadingZeros = '0'.repeat(Number(parts.shift) - 1);
  return `${parts.sign}0.${leadingZeros}${parts.integer}${parts.fraction ?? ''}`;
}

function canonicalNumber(text: string): string {
  const [integerDigits, fractionDigits = ''] = text
    .replace(/^[+\-]/v, '')
    .split('.');
  const integer = integerDigits.replace(/^0+/v, '') || '0';
  const fraction = fractionDigits.replace(/0+$/v, '');
  const magnitude = fraction ? `${integer}.${fraction}` : integer;
  return text.startsWith('-') && magnitude !== '0'
    ? `-${magnitude}`
    : magnitude;
}

function canonicalNumbers(
  values: readonly string[] | undefined,
): string[] | undefined {
  return values?.map((value) => canonicalNumber(value));
}

function canonicalFunction(fn: ShadingFunction): ShadingFunction {
  if (fn.functionType === '2') {
    return {
      functionType: '2',
      domain: fn.domain.map((value) => canonicalNumber(value)),
      range: canonicalNumbers(fn.range),
      c0: canonicalNumbers(fn.c0),
      c1: canonicalNumbers(fn.c1),
      n: canonicalNumber(fn.n),
    };
  }
  if (fn.functionType === '3') {
    return {
      functionType: '3',
      domain: fn.domain.map((value) => canonicalNumber(value)),
      range: canonicalNumbers(fn.range),
      functions: fn.functions.map((inner) => canonicalFunction(inner)),
      bounds: fn.bounds.map((value) => canonicalNumber(value)),
      encode: fn.encode.map((value) => canonicalNumber(value)),
    };
  }
  return {
    functionType: '4',
    domain: fn.domain.map((value) => canonicalNumber(value)),
    range: fn.range.map((value) => canonicalNumber(value)),
    stream: fn.stream,
  };
}

function canonicalFunctionBasedShadingFunction(
  fn: FunctionBasedShadingFunction,
): FunctionBasedShadingFunction {
  return {
    functionType: '4',
    range: fn.range.map((value) => canonicalNumber(value)),
    stream: fn.stream,
  };
}

function canonicalShading(shading: Shading): Shading {
  const common = {
    colorSpace: shading.colorSpace,
    background: canonicalNumbers(shading.background),
    bbox: canonicalNumbers(shading.bbox),
    antiAlias: shading.antiAlias,
  };
  if (shading.shadingType === '1') {
    return {
      shadingType: '1',
      ...common,
      matrix: canonicalNumbers(shading.matrix),
      function: Array.isArray(shading.function)
        ? shading.function.map((fn) =>
            canonicalFunctionBasedShadingFunction(fn),
          )
        : canonicalFunctionBasedShadingFunction(shading.function),
    };
  }
  return {
    shadingType: shading.shadingType,
    ...common,
    coords: shading.coords.map((value) => canonicalNumber(value)),
    domain: canonicalNumbers(shading.domain),
    function: Array.isArray(shading.function)
      ? shading.function.map((fn) => canonicalFunction(fn))
      : canonicalFunction(shading.function),
    extend: shading.extend,
  };
}

/**
 * Returns the string that identifies a painted shading for matching: two of
 * them match exactly when their keys are equal. Numbers are compared as
 * decimal numbers, so `"0.5"` equals `".50"`.
 */
export function paintedShadingKey({
  shading,
  softMask,
}: PaintedShading): string {
  return JSON.stringify({
    shading: canonicalShading(shading),
    softMask: softMask && {
      s: softMask.s,
      group: {
        colorSpace: softMask.group.colorSpace,
        isolated: softMask.group.isolated,
        knockout: softMask.group.knockout,
        shading: canonicalShading(softMask.group.shading),
      },
    },
  });
}

function keysOf(dictionary: mupdfType.PDFObject): string[] {
  const keys: string[] = [];
  dictionary.forEach((_value, key) => {
    keys.push(String(key));
  });
  return keys;
}

function hasOnlyKnownKeys(
  dictionary: mupdfType.PDFObject,
  { required, optional }: KnownKeys,
  ignored: readonly string[] = [],
): boolean {
  const keys = keysOf(dictionary).filter((key) => !ignored.includes(key));
  return (
    required.every((key) => keys.includes(key)) &&
    keys.every((key) => required.includes(key) || optional.includes(key))
  );
}

function readNumber(object: mupdfType.PDFObject): string | null {
  return object.isNumber()
    ? withoutNegativeExponent(shortestSinglePrecisionDecimal(object.asNumber()))
    : null;
}

function readArray<T>(
  array: mupdfType.PDFObject,
  readItem: (item: mupdfType.PDFObject) => T | null,
): T[] | null {
  if (!array.isArray()) {
    return null;
  }
  const items: T[] = [];
  for (let index = 0; index < array.length; index++) {
    using item = disposable(array.get(index));
    const value = readItem(item);
    if (value === null) {
      return null;
    }
    items.push(value);
  }
  return items;
}

function readEntry<T>(
  dictionary: mupdfType.PDFObject,
  key: string,
  read: (value: mupdfType.PDFObject) => T | null,
): T | null | undefined {
  using value = disposable(dictionary.get(key));
  return value.isNull() ? undefined : read(value);
}

const readNumbers = (array: mupdfType.PDFObject) =>
  readArray(array, readNumber);
const readBoolean = (object: mupdfType.PDFObject) =>
  object.isBoolean() ? object.asBoolean() : null;
const readBooleans = (array: mupdfType.PDFObject) =>
  readArray(array, readBoolean);

function withoutAbsentEntries(
  entries: Record<string, unknown>,
): Record<string, unknown> | null {
  const present = Object.entries(entries).filter(
    ([, value]) => value !== undefined,
  );
  return present.some(([, value]) => value === null)
    ? null
    : Object.fromEntries(present);
}

function readFunction(
  object: mupdfType.PDFObject,
  describesDomain = true,
): Record<string, unknown> | null {
  if (!object.isDictionary()) {
    return null;
  }
  using typeObject = disposable(object.get('FunctionType'));
  const type = typeObject.isInteger() ? typeObject.asNumber() : 0;
  if (
    type === 2 &&
    !object.isStream() &&
    hasOnlyKnownKeys(object, FUNCTION_KEYS[2])
  ) {
    return withoutAbsentEntries({
      functionType: '2',
      domain: readEntry(object, 'Domain', readNumbers),
      range: readEntry(object, 'Range', readNumbers),
      c0: readEntry(object, 'C0', readNumbers),
      c1: readEntry(object, 'C1', readNumbers),
      n: readEntry(object, 'N', readNumber),
    });
  }
  if (
    type === 3 &&
    !object.isStream() &&
    hasOnlyKnownKeys(object, FUNCTION_KEYS[3])
  ) {
    return withoutAbsentEntries({
      functionType: '3',
      domain: readEntry(object, 'Domain', readNumbers),
      range: readEntry(object, 'Range', readNumbers),
      functions: readEntry(object, 'Functions', (functions) =>
        readArray(functions, readFunction),
      ),
      bounds: readEntry(object, 'Bounds', readNumbers),
      encode: readEntry(object, 'Encode', readNumbers),
    });
  }
  if (
    type === 4 &&
    object.isStream() &&
    hasOnlyKnownKeys(object, FUNCTION_KEYS[4], STREAM_STORAGE_KEYS)
  ) {
    using data = disposable(object.readStream());
    const domain = readEntry(object, 'Domain', readNumbers);
    return withoutAbsentEntries({
      functionType: '4',
      domain: describesDomain || domain === null ? domain : undefined,
      range: readEntry(object, 'Range', readNumbers),
      stream: data.asString(),
    });
  }
  return null;
}

function readShading(shading: mupdfType.PDFObject): Shading | null {
  if (!shading.isDictionary() || shading.isStream()) {
    return null;
  }
  using typeObject = disposable(shading.get('ShadingType'));
  const type = typeObject.isInteger() ? typeObject.asNumber() : 0;
  if (
    !(type in SHADING_KEYS) ||
    !hasOnlyKnownKeys(shading, SHADING_KEYS[type])
  ) {
    return null;
  }
  const describesDomain = type !== 1;
  const domain = readEntry(shading, 'Domain', readNumbers);
  const readShadingFunction = (fn: mupdfType.PDFObject) =>
    readFunction(fn, describesDomain);
  const description = withoutAbsentEntries({
    shadingType: String(type),
    colorSpace: readEntry(shading, 'ColorSpace', (colorSpace) =>
      colorSpace.isName() ? colorSpace.asName() : null,
    ),
    background: readEntry(shading, 'Background', readNumbers),
    bbox: readEntry(shading, 'BBox', readNumbers),
    antiAlias: readEntry(shading, 'AntiAlias', readBoolean),
    coords: readEntry(shading, 'Coords', readNumbers),
    domain: describesDomain || domain === null ? domain : undefined,
    matrix: readEntry(shading, 'Matrix', readNumbers),
    function: readEntry(shading, 'Function', (fn) =>
      fn.isArray()
        ? readArray(fn, readShadingFunction)
        : readShadingFunction(fn),
    ),
    extend: readEntry(shading, 'Extend', readBooleans),
  });
  const parsed = v.safeParse(ShadingSchema, description);
  return parsed.success ? parsed.output : null;
}

interface DisplayedArea {
  shadingDomain: string[] | undefined;
  functionDomain: string[] | undefined;
}

function readDomain(dictionary: mupdfType.PDFObject): string[] | undefined {
  return dictionary.isDictionary()
    ? (readEntry(dictionary, 'Domain', readNumbers) ?? undefined)
    : undefined;
}

function displayedAreaOf(shading: mupdfType.PDFObject): DisplayedArea {
  using type = disposable(shading.get('ShadingType'));
  if (!type.isInteger() || type.asNumber() !== 1) {
    return { shadingDomain: undefined, functionDomain: undefined };
  }
  using functions = disposable(shading.get('Function'));
  if (!functions.isArray()) {
    return {
      shadingDomain: readDomain(shading),
      functionDomain: readDomain(functions),
    };
  }
  using first = disposable(functions.get(0));
  return {
    shadingDomain: readDomain(shading),
    functionDomain: readDomain(first),
  };
}

function numberObject(
  document: mupdfType.PDFDocument,
  value: string,
): mupdfType.PDFObject {
  return /^[+\-]?\d+$/v.test(value)
    ? document.newInteger(Number(value))
    : document.newReal(Number(value));
}

function putArray<T>(
  document: mupdfType.PDFDocument,
  dictionary: mupdfType.PDFObject,
  key: string,
  values: readonly T[] | undefined,
  toObject: (value: T) => mupdfType.PDFObject,
): void {
  if (values === undefined) {
    return;
  }
  using array = disposable(document.newArray());
  for (const value of values) {
    using item = disposable(toObject(value));
    array.push(item);
  }
  dictionary.put(key, array);
}

function putNumbers(
  document: mupdfType.PDFDocument,
  dictionary: mupdfType.PDFObject,
  key: string,
  values: readonly string[] | undefined,
): void {
  putArray(document, dictionary, key, values, (value) =>
    numberObject(document, value),
  );
}

function createFunction(
  document: mupdfType.PDFDocument,
  mupdf: typeof import('mupdf'),
  fn: ShadingFunction | FunctionBasedShadingFunction,
  keptDomain?: string[],
): mupdfType.PDFObject {
  const dictionary = document.newDictionary();
  using type = disposable(document.newInteger(Number(fn.functionType)));
  dictionary.put('FunctionType', type);
  putNumbers(
    document,
    dictionary,
    'Domain',
    'domain' in fn ? fn.domain : keptDomain,
  );
  putNumbers(document, dictionary, 'Range', fn.range);
  if (fn.functionType === '2') {
    putNumbers(document, dictionary, 'C0', fn.c0);
    putNumbers(document, dictionary, 'C1', fn.c1);
    using exponent = disposable(numberObject(document, fn.n));
    dictionary.put('N', exponent);
    return dictionary;
  }
  if (fn.functionType === '3') {
    putArray(document, dictionary, 'Functions', fn.functions, (inner) =>
      createFunction(document, mupdf, inner),
    );
    putNumbers(document, dictionary, 'Bounds', fn.bounds);
    putNumbers(document, dictionary, 'Encode', fn.encode);
    return dictionary;
  }
  using data = disposable(new mupdf.Buffer(fn.stream));
  using streamDictionary = disposable(dictionary);
  return document.addStream(data, streamDictionary);
}

function writeShading(
  document: mupdfType.PDFDocument,
  mupdf: typeof import('mupdf'),
  shading: mupdfType.PDFObject,
  replacement: Shading,
  keptArea: DisplayedArea,
): void {
  using type = disposable(document.newInteger(Number(replacement.shadingType)));
  shading.put('ShadingType', type);
  using colorSpace = disposable(document.newName(replacement.colorSpace));
  shading.put('ColorSpace', colorSpace);
  putNumbers(document, shading, 'Background', replacement.background);
  putNumbers(document, shading, 'BBox', replacement.bbox);
  if (replacement.antiAlias !== undefined) {
    using antiAlias = disposable(document.newBoolean(replacement.antiAlias));
    shading.put('AntiAlias', antiAlias);
  }
  if (replacement.shadingType === '1') {
    putNumbers(document, shading, 'Domain', keptArea.shadingDomain);
    putNumbers(document, shading, 'Matrix', replacement.matrix);
  } else {
    putNumbers(document, shading, 'Coords', replacement.coords);
    putNumbers(document, shading, 'Domain', replacement.domain);
    putArray(document, shading, 'Extend', replacement.extend, (flag) =>
      document.newBoolean(flag),
    );
  }
  if (Array.isArray(replacement.function)) {
    putArray<ShadingFunction | FunctionBasedShadingFunction>(
      document,
      shading,
      'Function',
      replacement.function,
      (fn) => createFunction(document, mupdf, fn, keptArea.functionDomain),
    );
  } else {
    using fn = disposable(
      createFunction(
        document,
        mupdf,
        replacement.function,
        keptArea.functionDomain,
      ),
    );
    shading.put('Function', fn);
  }
}

function overwriteShading(
  document: mupdfType.PDFDocument,
  mupdf: typeof import('mupdf'),
  shading: mupdfType.PDFObject,
  replacement: Shading,
): void {
  const keptArea = displayedAreaOf(shading);
  for (const key of keysOf(shading)) {
    shading.delete(key);
  }
  writeShading(document, mupdf, shading, replacement, keptArea);
}

const TILING_PATTERN_KEYS: KnownKeys = {
  required: [
    'PatternType',
    'PaintType',
    'TilingType',
    'BBox',
    'XStep',
    'YStep',
    'Resources',
  ],
  optional: ['Type', 'Matrix'],
};
const SHADING_PATTERN_KEYS: KnownKeys = {
  required: ['PatternType', 'Shading'],
  optional: ['Type', 'Matrix'],
};
const GROUP_FORM_KEYS: KnownKeys = {
  required: ['Subtype', 'BBox', 'Resources', 'Group'],
  optional: ['Type', 'FormType', 'Matrix'],
};
const GROUP_ATTRIBUTE_KEYS: KnownKeys = {
  required: ['S', 'CS'],
  optional: ['Type', 'I', 'K'],
};

function hasInteger(
  dictionary: mupdfType.PDFObject,
  key: string,
  expected: number,
): boolean {
  using value = disposable(dictionary.get(key));
  return value.isInteger() && value.asNumber() === expected;
}

function hasName(
  dictionary: mupdfType.PDFObject,
  key: string,
  expected: string,
): boolean {
  using value = disposable(dictionary.get(key));
  return value.isName() && value.asName() === expected;
}

function soleKey(dictionary: mupdfType.PDFObject): string | null {
  const keys = dictionary.isDictionary() ? keysOf(dictionary) : [];
  return keys.length === 1 ? keys[0] : null;
}

function isShadingPattern(pattern: mupdfType.PDFObject): boolean {
  return (
    pattern.isDictionary() &&
    !pattern.isStream() &&
    hasOnlyKnownKeys(pattern, SHADING_PATTERN_KEYS) &&
    hasInteger(pattern, 'PatternType', 2)
  );
}

function paintsOnlyPattern(
  content: mupdfType.PDFObject,
  patternName: string,
  graphicsStateName?: string,
): boolean {
  using data = disposable(content.readStream());
  const tokens = data.asString().match(/\/[^\s\/\[\]<>\(\)]*|[^\s\/]+/gv) ?? [];
  const selection = [
    ...(graphicsStateName === undefined ? [] : [`/${graphicsStateName}`, 'gs']),
    '/Pattern',
    'CS',
    '/Pattern',
    'cs',
    `/${patternName}`,
    'SCN',
    `/${patternName}`,
    'scn',
  ];
  const rectangle = tokens.slice(selection.length);
  return (
    selection.every((token, index) => tokens[index] === token) &&
    rectangle.length === 6 &&
    rectangle
      .slice(0, 4)
      .every((token) => /^[+\-]?(?:\d+\.?\d*|\.\d+)$/v.test(token)) &&
    rectangle[4] === 're' &&
    rectangle[5] === 'f*'
  );
}

type MaskedShading = PaintedShading & { softMask: ShadingSoftMask };

interface MaskedShadingParts {
  resources: mupdfType.PDFObject;
  graphicsStateName: string;
  graphicsState: mupdfType.PDFObject;
  softMask: mupdfType.PDFObject;
  group: mupdfType.PDFObject;
  groupAttributes: mupdfType.PDFObject;
  groupResources: mupdfType.PDFObject;
  maskName: string;
  maskPattern: mupdfType.PDFObject;
  maskShading: mupdfType.PDFObject;
  colorName: string;
  colorPattern: mupdfType.PDFObject;
  colorShading: mupdfType.PDFObject;
}

/**
 * Calls `use` with the objects of a gradient with opacity when `pattern` has
 * the form in which Skia writes one, and returns null otherwise.
 * https://source.chromium.org/chromium/chromium/src/+/refs/tags/160.0.8195.19:third_party/skia/src/pdf/SkPDFGradientShader.cpp;l=989-1048
 */
function withMaskedShadingParts<T>(
  pattern: mupdfType.PDFObject,
  use: (parts: MaskedShadingParts) => T,
): T | null {
  if (
    !pattern.isStream() ||
    !hasOnlyKnownKeys(pattern, TILING_PATTERN_KEYS, STREAM_STORAGE_KEYS) ||
    !hasInteger(pattern, 'PaintType', 1) ||
    !hasInteger(pattern, 'TilingType', 1)
  ) {
    return null;
  }
  using resources = disposable(pattern.get('Resources'));
  if (
    !resources.isDictionary() ||
    !hasOnlyKnownKeys(resources, {
      required: ['ExtGState', 'Pattern'],
      optional: ['ProcSet'],
    })
  ) {
    return null;
  }
  using graphicsStates = disposable(resources.get('ExtGState'));
  using colorPatterns = disposable(resources.get('Pattern'));
  const graphicsStateName = soleKey(graphicsStates);
  const colorName = soleKey(colorPatterns);
  if (
    graphicsStateName === null ||
    colorName === null ||
    !paintsOnlyPattern(pattern, colorName, graphicsStateName)
  ) {
    return null;
  }
  using graphicsState = disposable(graphicsStates.get(graphicsStateName));
  if (
    !graphicsState.isDictionary() ||
    !hasOnlyKnownKeys(graphicsState, {
      required: ['SMask'],
      optional: ['Type'],
    })
  ) {
    return null;
  }
  using softMask = disposable(graphicsState.get('SMask'));
  if (
    !softMask.isDictionary() ||
    !hasOnlyKnownKeys(softMask, { required: ['S', 'G'], optional: ['Type'] }) ||
    !hasName(softMask, 'S', 'Luminosity')
  ) {
    return null;
  }
  using group = disposable(softMask.get('G'));
  if (
    !group.isStream() ||
    !hasOnlyKnownKeys(group, GROUP_FORM_KEYS, STREAM_STORAGE_KEYS) ||
    !hasName(group, 'Subtype', 'Form')
  ) {
    return null;
  }
  using groupAttributes = disposable(group.get('Group'));
  using groupResources = disposable(group.get('Resources'));
  if (
    !groupAttributes.isDictionary() ||
    !hasOnlyKnownKeys(groupAttributes, GROUP_ATTRIBUTE_KEYS) ||
    !hasName(groupAttributes, 'S', 'Transparency') ||
    !groupResources.isDictionary() ||
    !hasOnlyKnownKeys(groupResources, {
      required: ['Pattern'],
      optional: ['ProcSet'],
    })
  ) {
    return null;
  }
  using maskPatterns = disposable(groupResources.get('Pattern'));
  const maskName = soleKey(maskPatterns);
  if (maskName === null || !paintsOnlyPattern(group, maskName)) {
    return null;
  }
  using maskPattern = disposable(maskPatterns.get(maskName));
  using colorPattern = disposable(colorPatterns.get(colorName));
  if (!isShadingPattern(maskPattern) || !isShadingPattern(colorPattern)) {
    return null;
  }
  using maskShading = disposable(maskPattern.get('Shading'));
  using colorShading = disposable(colorPattern.get('Shading'));
  return use({
    resources,
    graphicsStateName,
    graphicsState,
    softMask,
    group,
    groupAttributes,
    groupResources,
    maskName,
    maskPattern,
    maskShading,
    colorName,
    colorPattern,
    colorShading,
  });
}

function readMaskedShading(pattern: mupdfType.PDFObject): MaskedShading | null {
  return withMaskedShadingParts(pattern, (parts) => {
    const shading = readShading(parts.colorShading);
    const maskShading = readShading(parts.maskShading);
    const group = withoutAbsentEntries({
      colorSpace: readEntry(parts.groupAttributes, 'CS', (colorSpace) =>
        colorSpace.isName() ? colorSpace.asName() : null,
      ),
      isolated: readEntry(parts.groupAttributes, 'I', readBoolean),
      knockout: readEntry(parts.groupAttributes, 'K', readBoolean),
      shading: maskShading,
    });
    const parsed = v.safeParse(PaintedShadingSchema, {
      shading,
      softMask: { s: 'Luminosity', group },
    });
    return parsed.success && parsed.output.softMask
      ? { shading: parsed.output.shading, softMask: parsed.output.softMask }
      : null;
  });
}

function copyEntries(
  source: mupdfType.PDFObject,
  target: mupdfType.PDFObject,
  except: readonly string[],
): void {
  const entries: { key: string; value: mupdfType.PDFObject & Disposable }[] =
    [];
  source.forEach((value, key) => {
    entries.push({ key: String(key), value: disposable(value) });
  });
  for (const entry of entries) {
    using value = entry.value;
    if (!except.includes(entry.key)) {
      target.put(entry.key, value);
    }
  }
}

function copyWith(
  document: mupdfType.PDFDocument,
  source: mupdfType.PDFObject,
  changes: Record<string, mupdfType.PDFObject | undefined>,
  except: readonly string[] = [],
): mupdfType.PDFObject {
  const copy = document.newDictionary();
  copyEntries(source, copy, [...Object.keys(changes), ...except]);
  for (const [key, value] of Object.entries(changes)) {
    if (value !== undefined) {
      copy.put(key, value);
    }
  }
  return copy;
}

function copyPatternWithShading(
  document: mupdfType.PDFDocument,
  mupdf: typeof import('mupdf'),
  pattern: mupdfType.PDFObject,
  shading: mupdfType.PDFObject,
  replacement: Shading,
): mupdfType.PDFObject {
  using replaced = disposable(document.newDictionary());
  writeShading(
    document,
    mupdf,
    replaced,
    replacement,
    displayedAreaOf(shading),
  );
  return copyWith(document, pattern, { Shading: replaced });
}

function singleEntry(
  document: mupdfType.PDFDocument,
  name: string,
  value: mupdfType.PDFObject,
): mupdfType.PDFObject {
  const dictionary = document.newDictionary();
  dictionary.put(name, value);
  return dictionary;
}

/**
 * Rewrites the two shadings and the transparency group of a gradient with
 * opacity. The objects below the tiling pattern are written anew, so that a
 * pattern or a group that another gradient shares stays as it is.
 */
function replaceMaskedShading(
  document: mupdfType.PDFDocument,
  mupdf: typeof import('mupdf'),
  pattern: mupdfType.PDFObject,
  replacement: MaskedShading,
): void {
  withMaskedShadingParts(pattern, (parts) => {
    const group = replacement.softMask.group;
    using maskPattern = disposable(
      copyPatternWithShading(
        document,
        mupdf,
        parts.maskPattern,
        parts.maskShading,
        group.shading,
      ),
    );
    using maskPatterns = disposable(
      singleEntry(document, parts.maskName, maskPattern),
    );
    using groupResources = disposable(
      copyWith(document, parts.groupResources, { Pattern: maskPatterns }),
    );
    using colorSpace = disposable(document.newName(group.colorSpace));
    using isolated = disposable(document.newBoolean(group.isolated ?? false));
    using knockout = disposable(document.newBoolean(group.knockout ?? false));
    using groupAttributes = disposable(
      copyWith(document, parts.groupAttributes, {
        CS: colorSpace,
        I: group.isolated === undefined ? undefined : isolated,
        K: group.knockout === undefined ? undefined : knockout,
      }),
    );
    using groupDictionary = disposable(
      copyWith(
        document,
        parts.group,
        { Resources: groupResources, Group: groupAttributes },
        STREAM_STORAGE_KEYS,
      ),
    );
    using groupContent = disposable(parts.group.readStream());
    using groupForm = disposable(
      document.addStream(groupContent, groupDictionary),
    );
    using softMask = disposable(
      copyWith(document, parts.softMask, { G: groupForm }),
    );
    using graphicsState = disposable(
      copyWith(document, parts.graphicsState, { SMask: softMask }),
    );
    using graphicsStates = disposable(
      singleEntry(document, parts.graphicsStateName, graphicsState),
    );
    using colorPattern = disposable(
      copyPatternWithShading(
        document,
        mupdf,
        parts.colorPattern,
        parts.colorShading,
        replacement.shading,
      ),
    );
    using colorPatterns = disposable(
      singleEntry(document, parts.colorName, colorPattern),
    );
    using resources = disposable(
      copyWith(document, parts.resources, {
        ExtGState: graphicsStates,
        Pattern: colorPatterns,
      }),
    );
    pattern.put('Resources', resources);
  });
}

interface Traversal {
  visited: Set<string>;
  visitShading: (shading: mupdfType.PDFObject, inSoftMask: boolean) => void;
  visitMaskedShading: (
    pattern: mupdfType.PDFObject,
    description: MaskedShading,
    inSoftMask: boolean,
  ) => void;
}

function isFirstVisit(
  traversal: Traversal,
  object: mupdfType.PDFObject,
  role: string,
  inSoftMask: boolean,
): boolean {
  // A direct object belongs to one container, so only an indirect object can
  // be reached more than once.
  const number = object.asIndirect();
  if (!number) {
    return true;
  }
  const key = `${role} ${number}${inSoftMask ? ' in soft mask' : ''}`;
  if (traversal.visited.has(key)) {
    return false;
  }
  traversal.visited.add(key);
  return true;
}

function forEachResource(
  traversal: Traversal,
  resources: mupdfType.PDFObject,
  category: string,
  inSoftMask: boolean,
  visit: (value: mupdfType.PDFObject) => void,
): void {
  using dictionary = disposable(resources.get(category));
  if (
    !dictionary.isDictionary() ||
    !isFirstVisit(traversal, dictionary, `${category} dictionary`, inSoftMask)
  ) {
    return;
  }
  const values: (mupdfType.PDFObject & Disposable)[] = [];
  dictionary.forEach((value) => {
    values.push(disposable(value));
  });
  for (const item of values) {
    using value = item;
    visit(value);
  }
}

function visitShading(
  traversal: Traversal,
  shading: mupdfType.PDFObject,
  inSoftMask: boolean,
): void {
  if (isFirstVisit(traversal, shading, 'shading', inSoftMask)) {
    traversal.visitShading(shading, inSoftMask);
  }
}

function visitResourcesOf(
  traversal: Traversal,
  holder: mupdfType.PDFObject,
  inSoftMask: boolean,
): void {
  if (
    !holder.isDictionary() ||
    !isFirstVisit(traversal, holder, 'resource holder', inSoftMask)
  ) {
    return;
  }
  using resources = disposable(holder.get('Resources'));
  visitResources(traversal, resources, inSoftMask);
}

function visitResources(
  traversal: Traversal,
  resources: mupdfType.PDFObject,
  inSoftMask: boolean,
): void {
  if (
    !resources.isDictionary() ||
    !isFirstVisit(traversal, resources, 'resource dictionary', inSoftMask)
  ) {
    return;
  }
  forEachResource(traversal, resources, 'Shading', inSoftMask, (shading) => {
    visitShading(traversal, shading, inSoftMask);
  });
  forEachResource(traversal, resources, 'Pattern', inSoftMask, (pattern) => {
    using patternType = disposable(pattern.get('PatternType'));
    if (patternType.isInteger() && patternType.asNumber() === 2) {
      if (isFirstVisit(traversal, pattern, 'shading pattern', inSoftMask)) {
        using shading = disposable(pattern.get('Shading'));
        visitShading(traversal, shading, inSoftMask);
      }
      return;
    }
    const maskedShading = readMaskedShading(pattern);
    if (maskedShading === null) {
      visitResourcesOf(traversal, pattern, inSoftMask);
    } else if (isFirstVisit(traversal, pattern, 'masked shading', inSoftMask)) {
      traversal.visitMaskedShading(pattern, maskedShading, inSoftMask);
    }
  });
  for (const category of ['XObject', 'Font']) {
    forEachResource(traversal, resources, category, inSoftMask, (holder) => {
      visitResourcesOf(traversal, holder, inSoftMask);
    });
  }
  forEachResource(traversal, resources, 'ExtGState', inSoftMask, (state) => {
    using group = disposable(state.get('SMask', 'G'));
    visitResourcesOf(traversal, group, true);
  });
}

function visitResourcesAbovePage(
  traversal: Traversal,
  page: mupdfType.PDFObject,
): void {
  let node = disposable(page);
  while (
    node.isDictionary() &&
    isFirstVisit(traversal, node, 'page tree node', false)
  ) {
    using current = node;
    using resources = disposable(current.get('Resources'));
    visitResources(traversal, resources, false);
    node = disposable(current.get('Parent'));
  }
  node.destroy();
}

type ListedItem = PaintedShading & { inSoftMask: boolean };

function colorSpaceName(shading: mupdfType.PDFObject): string | null {
  if (!shading.isDictionary()) {
    return null;
  }
  using colorSpace = disposable(shading.get('ColorSpace'));
  if (colorSpace.isName()) {
    return colorSpace.asName();
  }
  if (!colorSpace.isArray() || colorSpace.length === 0) {
    return null;
  }
  using family = disposable(colorSpace.get(0));
  return family.isName() ? family.asName() : null;
}

/**
 * Counts, by color space, the uses of color spaces other than DeviceCMYK and
 * DeviceGray.
 */
class IncompatibleColorSpaces {
  readonly #counts = new Map<string, number>();

  add(colorSpace: string | null): void {
    if (
      colorSpace !== null &&
      colorSpace !== 'DeviceCMYK' &&
      colorSpace !== 'DeviceGray'
    ) {
      this.#counts.set(colorSpace, (this.#counts.get(colorSpace) ?? 0) + 1);
    }
  }

  /**
   * Logs a warning for each color space, and returns the description of a
   * failure when there is any.
   */
  report(subject: string, unit: string): string | null {
    let total = 0;
    for (const [colorSpace, count] of this.#counts) {
      total += count;
      Logger.logWarn(
        `${subject} color space is incompatible with Device CMYK: ${count} ${unit} in ${colorSpace}`,
      );
    }
    return total > 0
      ? `${total} ${unit} incompatible with Device CMYK color`
      : null;
  }
}

/**
 * Creates a hook that rewrites each painted shading equal to the source of a
 * pair into the replacement of the first such pair, and that writes the
 * painted shadings it found to `listOutput` when a path is given. Pairs are
 * matched against the PDF as it is before anything is rewritten. A pair
 * whose source equals nothing in the PDF is reported as a warning.
 *
 * Unless `ifIncompatibleShadingsFound` is `'ignore'`, the hook also reports
 * the color spaces other than DeviceCMYK and DeviceGray that remain after the
 * rewriting: those of shadings outside soft masks, and those of the soft mask
 * of a gradient with opacity. They are reported as warnings, and with
 * `'error'` also as entries added to `failures`.
 */
export function createReplaceShadingHook(
  pairs: readonly ShadingReplacementPair[],
  listOutput: string | undefined,
  ifIncompatibleShadingsFound: CmykConfig['experimentalIfIncompatibleShadingsFound'],
  failures: string[],
): PdfEditHook {
  if (
    pairs.length === 0 &&
    listOutput === undefined &&
    ifIncompatibleShadingsFound === 'ignore'
  ) {
    return {};
  }
  return {
    async afterVisit({ document, mupdf, setMinimumPdfVersion }) {
      const candidates = pairs.map((pair, pairIndex) => ({
        pairIndex,
        key: paintedShadingKey(pair.source),
        replacement: pair.replacement,
      }));
      const usedPairs = new Set<number>();
      const listedByKey = new Map<string, ListedItem>();
      const listAndMatch = (
        description: PaintedShading,
        inSoftMask: boolean,
      ): PaintedShading | undefined => {
        const key = paintedShadingKey(description);
        const listed = listedByKey.get(key) ?? {
          ...description,
          inSoftMask: false,
        };
        listed.inSoftMask ||= inSoftMask;
        listedByKey.set(key, listed);
        const candidate = candidates.find((item) => item.key === key);
        if (candidate) {
          usedPairs.add(candidate.pairIndex);
        }
        return candidate?.replacement;
      };
      const shadingMatches: {
        shading: mupdfType.PDFObject & Disposable;
        replacement: Shading;
      }[] = [];
      const matchedShadings = new Set<number>();
      const maskedShadingMatches = new Map<number, MaskedShading>();
      const incompatibleShadings = new IncompatibleColorSpaces();
      const incompatibleSoftMasks = new IncompatibleColorSpaces();
      const traversal: Traversal = {
        visited: new Set(),
        visitShading(shading, inSoftMask) {
          const description = readShading(shading);
          const replacement =
            description === null
              ? undefined
              : listAndMatch({ shading: description }, inSoftMask);
          if (!inSoftMask) {
            incompatibleShadings.add(
              replacement?.shading.colorSpace ?? colorSpaceName(shading),
            );
          }
          const number = shading.asIndirect();
          if (!replacement || matchedShadings.has(number)) {
            return;
          }
          if (number) {
            matchedShadings.add(number);
          }
          shadingMatches.push({
            shading: disposable(shading.resolve()),
            replacement: replacement.shading,
          });
        },
        visitMaskedShading(pattern, description, inSoftMask) {
          const replacement = listAndMatch(description, inSoftMask);
          const number = pattern.asIndirect();
          if (replacement?.softMask && !maskedShadingMatches.has(number)) {
            maskedShadingMatches.set(number, {
              shading: replacement.shading,
              softMask: replacement.softMask,
            });
          }
          if (!inSoftMask) {
            const written = maskedShadingMatches.get(number) ?? description;
            incompatibleShadings.add(written.shading.colorSpace);
            incompatibleShadings.add(written.softMask.group.shading.colorSpace);
            incompatibleSoftMasks.add(written.softMask.group.colorSpace);
          }
        },
      };

      const pageCount = document.countPages();
      for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
        using page = disposable(document.loadPage(pageIndex));
        visitResourcesAbovePage(traversal, page.getObject());
      }
      for (const [number, replacement] of maskedShadingMatches) {
        using pattern = disposable(document.newIndirect(number));
        replaceMaskedShading(document, mupdf, pattern, replacement);
      }
      for (const match of shadingMatches) {
        using shading = match.shading;
        overwriteShading(document, mupdf, shading, match.replacement);
      }
      if (shadingMatches.length > 0 || maskedShadingMatches.size > 0) {
        setMinimumPdfVersion(13);
      }

      pairs.forEach((_pair, pairIndex) => {
        if (!usedPairs.has(pairIndex)) {
          Logger.logWarn(
            `experimentalReplaceShading[${pairIndex}] matched no shading in the PDF`,
          );
        }
      });
      if (ifIncompatibleShadingsFound !== 'ignore') {
        const found = [
          incompatibleShadings.report('Shading', 'shading(s)'),
          incompatibleSoftMasks.report('Soft mask', 'soft mask(s)'),
        ].filter((failure) => failure !== null);
        if (ifIncompatibleShadingsFound === 'error') {
          failures.push(...found);
        }
      }
      if (listOutput !== undefined) {
        await fs.promises.mkdir(upath.dirname(listOutput), { recursive: true });
        await fs.promises.writeFile(
          listOutput,
          `${JSON.stringify([...listedByKey.values()], null, 2)}\n`,
        );
        Logger.logInfo(`Shading list saved to ${listOutput}`);
      }
    },
  };
}
