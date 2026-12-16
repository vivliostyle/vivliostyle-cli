import fs from 'node:fs';
import path from 'node:path';

import {
  decodePDFRawStream,
  PDFArray,
  PDFBool,
  type PDFContext,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  type PDFObject,
  PDFRawStream,
  PDFRef,
  PDFStream,
} from 'pdf-lib';
import * as v from 'valibot';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';

import type { CmykConfig } from '../src/config/resolve.js';
import {
  type FunctionBasedShadingFunction,
  type PaintedShading,
  type Shading,
  type ShadingFunction,
  type ShadingReplacementPair,
  VivliostyleConfigSchema,
} from '../src/config/schema.js';
import { Logger } from '../src/logger.js';
import {
  postProcessPDF,
  type SaveOption,
} from '../src/output/pdf-postprocess.js';

let temporaryDir: string;

beforeEach(() => {
  const root = path.join(import.meta.dirname, '..', '.tmp');
  fs.mkdirSync(root, { recursive: true });
  temporaryDir = fs.mkdtempSync(path.join(root, 'shading-'));
  onTestFinished(() =>
    fs.rmSync(temporaryDir, { recursive: true, force: true }),
  );
});

type LiteralObject = NonNullable<Parameters<PDFContext['stream']>[1]>;

type Plain =
  | number
  | boolean
  | string
  | Plain[]
  | { [key: string]: Plain }
  | undefined;

function plain(document: PDFDocument, object: PDFObject | undefined): Plain {
  if (object instanceof PDFRef) {
    return plain(document, document.context.lookup(object));
  }
  if (object instanceof PDFNumber) {
    return object.asNumber();
  }
  if (object instanceof PDFBool) {
    return object.asBoolean();
  }
  if (object instanceof PDFName) {
    return object.toString();
  }
  if (object instanceof PDFArray) {
    return object.asArray().map((item) => plain(document, item));
  }
  if (object instanceof PDFDict) {
    return Object.fromEntries(
      object
        .entries()
        .map(([key, value]) => [key.decodeText(), plain(document, value)]),
    );
  }
  if (object instanceof PDFRawStream) {
    const dictionary = plain(document, object.dict);
    return {
      ...(typeof dictionary === 'object' && !Array.isArray(dictionary)
        ? dictionary
        : {}),
      stream: Buffer.from(decodePDFRawStream(object).decode()).toString(),
    };
  }
  return undefined;
}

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

const rgbAxialDictionary = {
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
  Extend: [true, true],
};

const rgbAxial: Shading = {
  shadingType: '2',
  colorSpace: 'DeviceRGB',
  coords: ['0', '0', '100', '0'],
  function: {
    functionType: '2',
    domain: ['0', '1'],
    c0: ['1', '1', '1'],
    c1: ['0', '1', '1'],
    n: '1',
  },
  extend: [true, true],
};

const cmykFunction: ShadingFunction = {
  functionType: '2',
  domain: ['0', '1'],
  c0: ['0', '0', '0', '0'],
  c1: ['1', '0', '0', '0'],
  n: '1',
};

const cmykAxial: Shading = {
  shadingType: '2',
  colorSpace: 'DeviceCMYK',
  coords: ['0', '0', '100', '0'],
  function: cmykFunction,
  extend: [true, true],
};

const cmykAxialDictionary = {
  ShadingType: 2,
  ColorSpace: '/DeviceCMYK',
  Coords: [0, 0, 100, 0],
  Function: {
    FunctionType: 2,
    Domain: [0, 1],
    C0: [0, 0, 0, 0],
    C1: [1, 0, 0, 0],
    N: 1,
  },
  Extend: [true, true],
};

const rgbCalculatorCode = '{pop 1 0 0}';
const cmykCalculatorCode = '{pop 0 0 0 1}';

const rgbFunctionBased: Shading = {
  shadingType: '1',
  colorSpace: 'DeviceRGB',
  function: {
    functionType: '4',
    range: ['0', '1', '0', '1', '0', '1'],
    stream: rgbCalculatorCode,
  },
};

const cmykFunctionBased: Shading = {
  shadingType: '1',
  colorSpace: 'DeviceCMYK',
  function: {
    functionType: '4',
    range: ['0', '1', '0', '1', '0', '1', '0', '1'],
    stream: cmykCalculatorCode,
  },
};

const rgbMaskDictionary = {
  ...rgbAxialDictionary,
  Function: {
    FunctionType: 2,
    Domain: [0, 1],
    C0: [0.2, 0.2, 0.2],
    C1: [0.8, 0.8, 0.8],
    N: 1,
  },
};

const rgbMask: Shading = {
  ...rgbAxial,
  function: {
    functionType: '2',
    domain: ['0', '1'],
    c0: ['0.2', '0.2', '0.2'],
    c1: ['0.8', '0.8', '0.8'],
    n: '1',
  },
};

const grayMaskDictionary = {
  ShadingType: 2,
  ColorSpace: '/DeviceGray',
  Coords: [0, 0, 100, 0],
  Function: { FunctionType: 2, Domain: [0, 1], C0: [0.2], C1: [0.8], N: 1 },
  Extend: [true, true],
};

const grayMask: Shading = {
  shadingType: '2',
  colorSpace: 'DeviceGray',
  coords: ['0', '0', '100', '0'],
  function: {
    functionType: '2',
    domain: ['0', '1'],
    c0: ['0.2'],
    c1: ['0.8'],
    n: '1',
  },
  extend: [true, true],
};

type MaskedShading = Required<PaintedShading>;

const rgbMasked: MaskedShading = {
  shading: rgbAxial,
  softMask: {
    s: 'Luminosity',
    group: { colorSpace: 'DeviceRGB', isolated: true, shading: rgbMask },
  },
};

const grayMasked: MaskedShading = {
  shading: cmykAxial,
  softMask: {
    s: 'Luminosity',
    group: { colorSpace: 'DeviceGray', isolated: true, shading: grayMask },
  },
};

interface GradientWithOpacity {
  color?: LiteralObject;
  mask?: LiteralObject;
  maskPattern?: PDFRef;
  group?: LiteralObject;
  softMask?: LiteralObject;
  otherResources?: LiteralObject;
  content?: string;
  names?: { state: string; color: string; mask: string };
  size?: number;
}

const paintWithPattern = (name: string, size: number) =>
  `/Pattern CS/Pattern cs/${name} SCN/${name} scn\n0 0 ${size} ${size} re\nf*`;

function gradientWithOpacity(
  input: PDFDocument,
  {
    color = rgbAxialDictionary,
    mask = rgbMaskDictionary,
    maskPattern,
    group = { Type: 'Group', S: 'Transparency', CS: 'DeviceRGB', I: true },
    softMask = {},
    otherResources = {},
    names = { state: 'G7', color: 'P4', mask: 'P5' },
    size = 200,
    content = `/${names.state} gs\n${paintWithPattern(names.color, size)}`,
  }: GradientWithOpacity = {},
): PDFRef {
  const form = input.context.register(
    input.context.stream(paintWithPattern(names.mask, size), {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: [0, 0, size, size],
      Resources: {
        Pattern: {
          [names.mask]: maskPattern ?? {
            Type: 'Pattern',
            PatternType: 2,
            Matrix: [1, 0, 0, 1, size, 0],
            Shading: mask,
          },
        },
      },
      Group: group,
    }),
  );
  return input.context.register(
    input.context.stream(content, {
      Type: 'Pattern',
      PatternType: 1,
      PaintType: 1,
      TilingType: 1,
      BBox: [0, 0, size, size],
      XStep: size + 2,
      YStep: size + 2,
      Matrix: [1, 0, 0, 1, 0, size],
      Resources: {
        ExtGState: {
          [names.state]: {
            Type: 'ExtGState',
            SMask: { Type: 'Mask', S: 'Luminosity', G: form, ...softMask },
          },
        },
        Pattern: {
          [names.color]: {
            Type: 'Pattern',
            PatternType: 2,
            Matrix: [2, 0, 0, 2, size, size],
            Shading: color,
          },
        },
        ...otherResources,
      },
    }),
  );
}

function gradientWithOpacityTree({
  color,
  groupColorSpace,
  mask,
  names = { state: 'G7', color: 'P4', mask: 'P5' },
  size = 200,
}: {
  color: Plain;
  groupColorSpace: string;
  mask: Plain;
  names?: { state: string; color: string; mask: string };
  size?: number;
}): Plain {
  return {
    PatternType: 1,
    PaintType: 1,
    TilingType: 1,
    BBox: [0, 0, size, size],
    XStep: size + 2,
    YStep: size + 2,
    Matrix: [1, 0, 0, 1, 0, size],
    stream: `/${names.state} gs\n${paintWithPattern(names.color, size)}`,
    Resources: {
      ExtGState: {
        [names.state]: {
          SMask: {
            S: '/Luminosity',
            G: {
              Subtype: '/Form',
              BBox: [0, 0, size, size],
              stream: paintWithPattern(names.mask, size),
              Group: {
                S: '/Transparency',
                CS: `/${groupColorSpace}`,
                I: true,
              },
              Resources: {
                Pattern: {
                  [names.mask]: {
                    PatternType: 2,
                    Matrix: [1, 0, 0, 1, size, 0],
                    Shading: mask,
                  },
                },
              },
            },
          },
        },
      },
      Pattern: {
        [names.color]: {
          PatternType: 2,
          Matrix: [2, 0, 0, 2, size, size],
          Shading: color,
        },
      },
    },
  };
}

const inDeviceRgb = (dictionary: Record<string, Plain>) => ({
  ...dictionary,
  ColorSpace: '/DeviceRGB',
});

const rgbGradientWithOpacityTree = gradientWithOpacityTree({
  color: inDeviceRgb(rgbAxialDictionary),
  groupColorSpace: 'DeviceRGB',
  mask: inDeviceRgb(rgbMaskDictionary),
});

async function documentWithPatterns(
  patterns: (input: PDFDocument) => Record<string, PDFRef>,
): Promise<{ input: PDFDocument; patterns: Record<string, PDFRef> }> {
  const input = await PDFDocument.create();
  const references = patterns(input);
  input
    .addPage([200, 200])
    .node.set(
      PDFName.of('Resources'),
      input.context.obj({ Pattern: references }),
    );
  return { input, patterns: references };
}

it('replaces the color shading, the group color space and the mask shading of a gradient with opacity, and keeps the rest', async () => {
  const { input, patterns } = await documentWithPatterns((document) => ({
    P8: gradientWithOpacity(document),
  }));

  const output = await savePdf(input, {
    experimentalReplaceShading: [
      { source: rgbMasked, replacement: grayMasked },
    ],
  });

  expect(plain(output, output.context.lookup(patterns.P8))).toMatchObject(
    gradientWithOpacityTree({
      color: cmykAxialDictionary,
      groupColorSpace: 'DeviceGray',
      mask: grayMaskDictionary,
    }) as object,
  );
});

it('matches gradients with opacity that differ in where they are displayed, and lists them as one item', async () => {
  const other = {
    names: { state: 'G17', color: 'P14', mask: 'P15' },
    size: 100,
  };
  const { input, patterns } = await documentWithPatterns((document) => ({
    P8: gradientWithOpacity(document),
    P18: gradientWithOpacity(document, other),
  }));
  const listOutput = path.join(temporaryDir, 'shadings.json');

  const output = await savePdf(input, {
    experimentalReplaceShading: [
      { source: rgbMasked, replacement: grayMasked },
    ],
    experimentalShadingListOutput: listOutput,
  });

  expect({
    list: JSON.parse(fs.readFileSync(listOutput, 'utf8')),
    P8: plain(output, output.context.lookup(patterns.P8)),
    P18: plain(output, output.context.lookup(patterns.P18)),
  }).toMatchObject({
    list: [{ ...rgbMasked, inSoftMask: false }],
    P8: gradientWithOpacityTree({
      color: cmykAxialDictionary,
      groupColorSpace: 'DeviceGray',
      mask: grayMaskDictionary,
    }),
    P18: gradientWithOpacityTree({
      color: cmykAxialDictionary,
      groupColorSpace: 'DeviceGray',
      mask: grayMaskDictionary,
      ...other,
    }),
  });
});

it('keeps the domain of a function-based color shading of a replaced gradient with opacity', async () => {
  const { input, patterns } = await documentWithPatterns((document) => ({
    P8: gradientWithOpacity(document, {
      color: {
        ShadingType: 1,
        ColorSpace: 'DeviceRGB',
        Domain: [-1, 2, -3, 4],
        Function: document.context.register(
          document.context.stream(rgbCalculatorCode, {
            FunctionType: 4,
            Domain: [-1, 2, -3, 4],
            Range: [0, 1, 0, 1, 0, 1],
          }),
        ),
      },
    }),
  }));

  const output = await savePdf(input, {
    experimentalReplaceShading: [
      {
        source: { ...rgbMasked, shading: rgbFunctionBased },
        replacement: { ...grayMasked, shading: cmykFunctionBased },
      },
    ],
  });

  expect(plain(output, output.context.lookup(patterns.P8))).toMatchObject(
    gradientWithOpacityTree({
      color: {
        ShadingType: 1,
        ColorSpace: '/DeviceCMYK',
        Domain: [-1, 2, -3, 4],
        Function: { Domain: [-1, 2, -3, 4], stream: cmykCalculatorCode },
      },
      groupColorSpace: 'DeviceGray',
      mask: grayMaskDictionary,
    }) as object,
  );
});

it.each<[string, MaskedShading]>([
  ['the color shading', { ...rgbMasked, shading: cmykAxial }],
  [
    'the group color space',
    {
      ...rgbMasked,
      softMask: {
        s: 'Luminosity',
        group: { ...rgbMasked.softMask.group, colorSpace: 'DeviceGray' },
      },
    },
  ],
  [
    'the isolated flag of the group',
    {
      ...rgbMasked,
      softMask: {
        s: 'Luminosity',
        group: { colorSpace: 'DeviceRGB', shading: rgbMask },
      },
    },
  ],
  [
    'the knockout flag of the group',
    {
      ...rgbMasked,
      softMask: {
        s: 'Luminosity',
        group: { ...rgbMasked.softMask.group, knockout: false },
      },
    },
  ],
  [
    'the mask shading',
    {
      ...rgbMasked,
      softMask: {
        s: 'Luminosity',
        group: { ...rgbMasked.softMask.group, shading: rgbAxial },
      },
    },
  ],
])(
  'leaves a gradient with opacity unchanged when %s differs from the source',
  async (_name, source) => {
    const { input, patterns } = await documentWithPatterns((document) => ({
      P8: gradientWithOpacity(document),
    }));

    const output = await savePdf(input, {
      experimentalReplaceShading: [{ source, replacement: grayMasked }],
    });

    expect(plain(output, output.context.lookup(patterns.P8))).toMatchObject(
      rgbGradientWithOpacityTree as object,
    );
  },
);

it('leaves a gradient with opacity unchanged when a pair of shadings names its color shading', async () => {
  const { input, patterns } = await documentWithPatterns((document) => ({
    P8: gradientWithOpacity(document),
  }));

  const output = await savePdf(input, {
    experimentalReplaceShading: [
      { source: { shading: rgbAxial }, replacement: { shading: cmykAxial } },
    ],
  });

  expect(plain(output, output.context.lookup(patterns.P8))).toMatchObject(
    rgbGradientWithOpacityTree as object,
  );
});

it('leaves the other gradient unchanged when two gradients with opacity share the pattern of their mask', async () => {
  const otherColor = { ...rgbAxialDictionary, Coords: [0, 0, 50, 0] };
  const { input, patterns } = await documentWithPatterns((document) => {
    const maskPattern = document.context.register(
      document.context.obj({
        Type: 'Pattern',
        PatternType: 2,
        Matrix: [1, 0, 0, 1, 200, 0],
        Shading: rgbMaskDictionary,
      }),
    );
    return {
      P8: gradientWithOpacity(document, { maskPattern }),
      P18: gradientWithOpacity(document, { maskPattern, color: otherColor }),
    };
  });

  const output = await savePdf(input, {
    experimentalReplaceShading: [
      { source: rgbMasked, replacement: grayMasked },
    ],
  });

  expect({
    P8: plain(output, output.context.lookup(patterns.P8)),
    P18: plain(output, output.context.lookup(patterns.P18)),
  }).toMatchObject({
    P8: gradientWithOpacityTree({
      color: cmykAxialDictionary,
      groupColorSpace: 'DeviceGray',
      mask: grayMaskDictionary,
    }),
    P18: gradientWithOpacityTree({
      color: inDeviceRgb(otherColor),
      groupColorSpace: 'DeviceRGB',
      mask: inDeviceRgb(rgbMaskDictionary),
    }),
  });
});

it.each<[string, GradientWithOpacity]>([
  [
    'holds another resource',
    { otherResources: { Shading: { Sh0: rgbAxialDictionary } } },
  ],
  [
    'paints more than the color shading',
    {
      content: `/G7 gs\n${paintWithPattern('P4', 200)}\n0 0 10 10 re\nf*`,
    },
  ],
  ['has a soft mask with a backdrop color', { softMask: { BC: [0, 0, 0] } }],
  ['has a soft mask of the subtype Alpha', { softMask: { S: 'Alpha' } }],
  [
    'has a group in a color space other than the device color spaces',
    {
      group: {
        Type: 'Group',
        S: 'Transparency',
        CS: ['CalRGB', { WhitePoint: [0.9505, 1, 1.089] }],
        I: true,
      },
    },
  ],
])(
  'lists the shadings one by one when the tiling pattern %s',
  async (_name, difference) => {
    const { input } = await documentWithPatterns((document) => ({
      P8: gradientWithOpacity(document, difference),
    }));
    const listOutput = path.join(temporaryDir, 'shadings.json');

    await savePdf(input, { experimentalShadingListOutput: listOutput });

    expect(JSON.parse(fs.readFileSync(listOutput, 'utf8'))).toEqual(
      expect.arrayContaining([
        { shading: rgbAxial, inSoftMask: false },
        { shading: rgbMask, inSoftMask: true },
      ]),
    );
  },
);

async function documentWithPatternShading(
  shading: LiteralObject,
): Promise<PDFDocument> {
  const input = await PDFDocument.create();
  const page = input.addPage([200, 200]);
  const pattern = input.context.register(
    input.context.obj({ PatternType: 2, Shading: shading }),
  );
  page.node.set(
    PDFName.of('Resources'),
    input.context.obj({ Pattern: { P0: pattern } }),
  );
  return input;
}

function patternShading(document: PDFDocument, pageIndex = 0): Plain {
  const pattern = document
    .getPage(pageIndex)
    .node.Resources()
    ?.lookup(PDFName.of('Pattern'), PDFDict)
    .lookup(PDFName.of('P0'), PDFDict);
  return plain(document, pattern?.get(PDFName.of('Shading')));
}

function parsePairs(pairs: unknown): boolean {
  return v.safeParse(VivliostyleConfigSchema, {
    entry: 'manuscript.md',
    pdfPostprocess: { experimentalReplaceShading: pairs },
  }).success;
}

it('rewrites a shading whose entries all equal the source into the replacement', async () => {
  const input = await documentWithPatternShading(rgbAxialDictionary);

  const output = await savePdf(input, {
    experimentalReplaceShading: [
      { source: { shading: rgbAxial }, replacement: { shading: cmykAxial } },
    ],
  });

  expect(patternShading(output)).toEqual(cmykAxialDictionary);
});

it.each([
  ['a different coordinate', { Coords: [0, 0, 101, 0] }],
  ['a different color space', { ColorSpace: 'DeviceGray' }],
  [
    'a different function value',
    {
      Function: {
        FunctionType: 2,
        Domain: [0, 1],
        C0: [1, 1, 1],
        C1: [0, 1, 0.5],
        N: 1,
      },
    },
  ],
  ['an entry the source omits', { Background: [1, 1, 1] }],
  ['no entry where the source has one', { Extend: undefined }],
  [
    'the default value where the source has another',
    { Extend: [false, false] },
  ],
])('leaves a shading with %s unchanged', async (_name, difference) => {
  const dictionary = Object.fromEntries(
    Object.entries({ ...rgbAxialDictionary, ...difference }).filter(
      ([, value]) => value !== undefined,
    ),
  );
  const input = await documentWithPatternShading(dictionary);
  const before = patternShading(input);

  const output = await savePdf(input, {
    experimentalReplaceShading: [
      { source: { shading: rgbAxial }, replacement: { shading: cmykAxial } },
    ],
  });

  expect(patternShading(output)).toEqual(before);
});

it('compares numbers by the decimal value they denote', async () => {
  const input = await documentWithPatternShading({
    ...rgbAxialDictionary,
    Coords: [0, 0, 100.5, 0],
  });
  const source: Shading = {
    ...rgbAxial,
    coords: ['0.0', '+0', '100.50', '-0'],
    function: {
      functionType: '2',
      domain: ['0', '1.0'],
      c0: ['1', '1.00', '1.'],
      c1: ['.0', '1', '1'],
      n: '1.0',
    },
  };

  const output = await savePdf(input, {
    experimentalReplaceShading: [
      { source: { shading: source }, replacement: { shading: cmykAxial } },
    ],
  });

  expect(patternShading(output)).toEqual(cmykAxialDictionary);
});

it('leaves a shading unchanged when a source number has a digit that the listed number lacks', async () => {
  const input = await documentWithPatternShading(rgbAxialDictionary);
  const before = patternShading(input);

  const output = await savePdf(input, {
    experimentalReplaceShading: [
      {
        source: {
          shading: { ...rgbAxial, coords: ['0', '0', '100.000001', '0'] },
        },
        replacement: { shading: cmykAxial },
      },
    ],
  });

  expect(patternShading(output)).toEqual(before);
});

it('lists a number as the shortest decimal of its single-precision value, which a source matches', async () => {
  const input = await documentWithPatternShading({
    ...rgbAxialDictionary,
    Coords: [0, 0, 0.1234567891, 0],
  });
  const listed: Shading = {
    ...rgbAxial,
    coords: ['0', '0', '0.12345679', '0'],
  };
  const listOutput = path.join(temporaryDir, 'shadings.json');

  const output = await savePdf(input, {
    experimentalReplaceShading: [
      { source: { shading: listed }, replacement: { shading: cmykAxial } },
    ],
    experimentalShadingListOutput: listOutput,
  });

  expect({
    list: JSON.parse(fs.readFileSync(listOutput, 'utf8')),
    shading: patternShading(output),
  }).toEqual({
    list: [{ shading: listed, inSoftMask: false }],
    shading: cmykAxialDictionary,
  });
});

it('lists a number of small magnitude as a decimal string that a source accepts', async () => {
  const input = await documentWithPatternShading({
    ...rgbAxialDictionary,
    Coords: [0, 0, 0.00000015, 0],
  });
  const source: Shading = {
    ...rgbAxial,
    coords: ['0', '0', '0.00000015', '0'],
  };
  const listOutput = path.join(temporaryDir, 'shadings.json');

  const output = await savePdf(input, {
    experimentalReplaceShading: [
      { source: { shading: source }, replacement: { shading: cmykAxial } },
    ],
    experimentalShadingListOutput: listOutput,
  });

  expect({
    list: JSON.parse(fs.readFileSync(listOutput, 'utf8')),
    shading: patternShading(output),
  }).toEqual({
    list: [{ shading: source, inSoftMask: false }],
    shading: cmykAxialDictionary,
  });
});

it.each<[string, 'stream' | 'flateStream']>([
  ['stored as is', 'stream'],
  ['stored compressed', 'flateStream'],
])(
  'matches a calculator function %s by its decoded stream',
  async (_name, createStream) => {
    const input = await PDFDocument.create();
    const page = input.addPage([200, 200]);
    const calculator = input.context.register(
      input.context[createStream](rgbCalculatorCode, {
        FunctionType: 4,
        Domain: [0, 1, 0, 1],
        Range: [0, 1, 0, 1, 0, 1],
      }),
    );
    const pattern = input.context.register(
      input.context.obj({
        PatternType: 2,
        Shading: {
          ShadingType: 1,
          ColorSpace: 'DeviceRGB',
          Domain: [0, 1, 0, 1],
          Function: calculator,
        },
      }),
    );
    page.node.set(
      PDFName.of('Resources'),
      input.context.obj({ Pattern: { P0: pattern } }),
    );

    const output = await savePdf(input, {
      experimentalReplaceShading: [
        {
          source: { shading: rgbFunctionBased },
          replacement: { shading: cmykFunctionBased },
        },
      ],
    });

    expect(patternShading(output)).toMatchObject({
      ShadingType: 1,
      ColorSpace: '/DeviceCMYK',
      Function: {
        FunctionType: 4,
        Range: [0, 1, 0, 1, 0, 1, 0, 1],
        stream: cmykCalculatorCode,
      },
    });
  },
);

async function documentWithFunctionBasedShadings(
  domains: number[][],
): Promise<PDFDocument> {
  const input = await PDFDocument.create();
  for (const domain of domains) {
    const calculator = input.context.register(
      input.context.stream(rgbCalculatorCode, {
        FunctionType: 4,
        Domain: domain,
        Range: [0, 1, 0, 1, 0, 1],
      }),
    );
    input.addPage([200, 200]).node.set(
      PDFName.of('Resources'),
      input.context.obj({
        Pattern: {
          P0: {
            PatternType: 2,
            Shading: {
              ShadingType: 1,
              ColorSpace: 'DeviceRGB',
              Domain: domain,
              Function: calculator,
            },
          },
        },
      }),
    );
  }
  return input;
}

it('matches a function-based shading whatever its domain is, and keeps the domain', async () => {
  const domains = [
    [-1, 2, -3, 4],
    [-1.5, 1.5, -2.5, 4.5],
  ];
  const input = await documentWithFunctionBasedShadings(domains);
  const listOutput = path.join(temporaryDir, 'shadings.json');

  const output = await savePdf(input, {
    experimentalReplaceShading: [
      {
        source: { shading: rgbFunctionBased },
        replacement: { shading: cmykFunctionBased },
      },
    ],
    experimentalShadingListOutput: listOutput,
  });

  expect({
    list: JSON.parse(fs.readFileSync(listOutput, 'utf8')),
    shadings: [patternShading(output, 0), patternShading(output, 1)],
  }).toMatchObject({
    list: [{ shading: rgbFunctionBased, inSoftMask: false }],
    shadings: domains.map((domain) => ({
      ColorSpace: '/DeviceCMYK',
      Domain: domain,
      Function: { Domain: domain, stream: cmykCalculatorCode },
    })),
  });
});

it('drops the domain of a function-based shading that an axial shading replaces', async () => {
  const input = await documentWithFunctionBasedShadings([[-1, 2, -3, 4]]);

  const output = await savePdf(input, {
    experimentalReplaceShading: [
      {
        source: { shading: rgbFunctionBased },
        replacement: { shading: cmykAxial },
      },
    ],
  });

  expect(patternShading(output)).toEqual(cmykAxialDictionary);
});

it('replaces a shading with one of another shading type', async () => {
  const input = await documentWithPatternShading({
    ...rgbAxialDictionary,
    ShadingType: 3,
    Coords: [50, 50, 0, 50, 50, 40],
  });

  const output = await savePdf(input, {
    experimentalReplaceShading: [
      {
        source: {
          shading: {
            ...rgbAxial,
            shadingType: '3',
            coords: ['50', '50', '0', '50', '50', '40'],
          },
        },
        replacement: { shading: cmykAxial },
      },
    ],
  });

  expect(patternShading(output)).toEqual(cmykAxialDictionary);
});

it('matches and writes one function per color component', async () => {
  const component = (c1: number) => ({
    FunctionType: 2,
    Domain: [0, 1],
    C0: [0],
    C1: [c1],
    N: 1,
  });
  const input = await documentWithPatternShading({
    ...rgbAxialDictionary,
    Function: [component(1), component(0), component(0)],
  });
  const componentFunction = (c1: string): ShadingFunction => ({
    functionType: '2',
    domain: ['0', '1'],
    c0: ['0'],
    c1: [c1],
    n: '1',
  });

  const output = await savePdf(input, {
    experimentalReplaceShading: [
      {
        source: {
          shading: {
            ...rgbAxial,
            function: [
              componentFunction('1'),
              componentFunction('0'),
              componentFunction('0'),
            ],
          },
        },
        replacement: {
          shading: {
            ...cmykAxial,
            function: [
              componentFunction('0'),
              componentFunction('1'),
              componentFunction('1'),
              componentFunction('0'),
            ],
          },
        },
      },
    ],
  });

  expect(patternShading(output)).toMatchObject({
    ColorSpace: '/DeviceCMYK',
    Function: [component(0), component(1), component(1), component(0)],
  });
});

it('replaces shadings in shading resources, form XObjects, tiling patterns and soft masks', async () => {
  const input = await PDFDocument.create();
  const page = input.addPage([200, 200]);
  const shadingPattern = () =>
    input.context.register(
      input.context.obj({ PatternType: 2, Shading: rgbAxialDictionary }),
    );
  const form = (resources: LiteralObject) =>
    input.context.register(
      input.context.stream('', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 200, 200],
        Resources: resources,
      }),
    );
  const tiling = input.context.register(
    input.context.stream('', {
      PatternType: 1,
      PaintType: 1,
      TilingType: 1,
      BBox: [0, 0, 10, 10],
      XStep: 10,
      YStep: 10,
      Resources: { Pattern: { P0: shadingPattern() } },
    }),
  );
  const references = {
    resource: input.context.register(input.context.obj(rgbAxialDictionary)),
    form: form({ Pattern: { P0: shadingPattern() } }),
    softMask: form({ Pattern: { P0: shadingPattern() } }),
  };
  page.node.set(
    PDFName.of('Resources'),
    input.context.obj({
      Shading: { Sh0: references.resource },
      XObject: { X0: references.form },
      Pattern: { T0: tiling },
      ExtGState: {
        G0: {
          SMask: { Type: 'Mask', S: 'Luminosity', G: references.softMask },
        },
      },
    }),
  );

  const output = await savePdf(input, {
    experimentalReplaceShading: [
      { source: { shading: rgbAxial }, replacement: { shading: cmykAxial } },
    ],
  });

  const nestedShading = (reference: PDFRef) =>
    plain(
      output,
      output.context
        .lookup(reference, PDFStream)
        .dict.lookup(PDFName.of('Resources'), PDFDict)
        .lookup(PDFName.of('Pattern'), PDFDict)
        .lookup(PDFName.of('P0'), PDFDict)
        .get(PDFName.of('Shading')),
    );
  expect({
    resource: plain(output, references.resource),
    form: nestedShading(references.form),
    tiling: nestedShading(tiling),
    softMask: nestedShading(references.softMask),
  }).toEqual({
    resource: cmykAxialDictionary,
    form: cmykAxialDictionary,
    tiling: cmykAxialDictionary,
    softMask: cmykAxialDictionary,
  });
});

it('replaces a shading on a page whose other resources hold no shading', async () => {
  const input = await PDFDocument.create();
  const page = input.addPage([200, 200]);
  const image = input.context.register(
    input.context.stream('\u0000', {
      Type: 'XObject',
      Subtype: 'Image',
      Width: 1,
      Height: 1,
      ColorSpace: 'DeviceGray',
      BitsPerComponent: 8,
    }),
  );
  page.node.set(
    PDFName.of('Resources'),
    input.context.obj({
      Pattern: {
        P0: { PatternType: 2, Shading: rgbAxialDictionary },
      },
      ExtGState: { G0: { ca: 0.5 } },
      XObject: { X0: image },
      Font: { F0: { Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica' } },
    }),
  );

  const output = await savePdf(input, {
    experimentalReplaceShading: [
      { source: { shading: rgbAxial }, replacement: { shading: cmykAxial } },
    ],
  });

  expect(patternShading(output)).toEqual(cmykAxialDictionary);
});

type PatternsOf = (output: PDFDocument) => PDFDict | undefined;

it.each<[string, (input: PDFDocument, patterns: LiteralObject) => PatternsOf]>([
  [
    'pages share an indirect resource dictionary',
    (input, patterns) => {
      const shared = input.context.register(
        input.context.obj({ Pattern: patterns }),
      );
      for (const page of input.getPages()) {
        page.node.set(PDFName.of('Resources'), shared);
      }
      return (output) =>
        output.context
          .lookup(shared, PDFDict)
          .lookup(PDFName.of('Pattern'), PDFDict);
    },
  ],
  [
    'pages inherit a resource dictionary from the page tree',
    (input, patterns) => {
      for (const page of input.getPages()) {
        page.node.delete(PDFName.of('Resources'));
      }
      input.catalog
        .Pages()
        .set(PDFName.of('Resources'), input.context.obj({ Pattern: patterns }));
      return (output) =>
        output
          .getPage(1)
          .node.Resources()
          ?.lookup(PDFName.of('Pattern'), PDFDict);
    },
  ],
  [
    'form XObjects share an indirect resource dictionary',
    (input, patterns) => {
      const shared = input.context.register(
        input.context.obj({ Pattern: patterns }),
      );
      for (const page of input.getPages()) {
        const form = input.context.register(
          input.context.stream('', {
            Type: 'XObject',
            Subtype: 'Form',
            BBox: [0, 0, 200, 200],
            Resources: shared,
          }),
        );
        page.node.set(
          PDFName.of('Resources'),
          input.context.obj({ XObject: { X0: form } }),
        );
      }
      return (output) =>
        output.context
          .lookup(shared, PDFDict)
          .lookup(PDFName.of('Pattern'), PDFDict);
    },
  ],
  [
    'resource dictionaries share an indirect pattern dictionary',
    (input, patterns) => {
      const shared = input.context.register(input.context.obj(patterns));
      for (const page of input.getPages()) {
        page.node.set(
          PDFName.of('Resources'),
          input.context.obj({ Pattern: shared }),
        );
      }
      return (output) => output.context.lookup(shared, PDFDict);
    },
  ],
  [
    'a form XObject is drawn and is also used as a soft mask',
    (input, patterns) => {
      const form = input.context.register(
        input.context.stream('', {
          Type: 'XObject',
          Subtype: 'Form',
          BBox: [0, 0, 200, 200],
          Resources: { Pattern: patterns },
        }),
      );
      for (const page of input.getPages()) {
        page.node.set(
          PDFName.of('Resources'),
          input.context.obj({
            XObject: { X0: form },
            ExtGState: {
              G0: { SMask: { Type: 'Mask', S: 'Luminosity', G: form } },
            },
          }),
        );
      }
      return (output) =>
        output.context
          .lookup(form, PDFStream)
          .dict.lookup(PDFName.of('Resources'), PDFDict)
          .lookup(PDFName.of('Pattern'), PDFDict);
    },
  ],
])(
  'applies one pair to a shading that is reached twice when %s',
  async (_name, usePatterns) => {
    const input = await PDFDocument.create();
    input.addPage([200, 200]);
    input.addPage([200, 200]);
    const patternsOf = usePatterns(input, {
      P0: { PatternType: 2, Shading: rgbAxialDictionary },
    });
    const grayAxial: Shading = {
      ...rgbAxial,
      colorSpace: 'DeviceGray',
      function: { functionType: '2', domain: ['0', '1'], n: '1' },
    };
    const listOutput = path.join(temporaryDir, 'shadings.json');

    const output = await savePdf(input, {
      experimentalReplaceShading: [
        { source: { shading: rgbAxial }, replacement: { shading: cmykAxial } },
        { source: { shading: cmykAxial }, replacement: { shading: grayAxial } },
      ],
      experimentalShadingListOutput: listOutput,
    });

    expect({
      listed: JSON.parse(fs.readFileSync(listOutput, 'utf8')).map(
        (item: { shading: Shading }) => item.shading,
      ),
      shading: plain(
        output,
        patternsOf(output)
          ?.lookup(PDFName.of('P0'), PDFDict)
          .get(PDFName.of('Shading')),
      ),
    }).toEqual({ listed: [rgbAxial], shading: cmykAxialDictionary });
  },
);

it('applies the first pair whose source matches', async () => {
  const input = await documentWithPatternShading(rgbAxialDictionary);
  const grayAxial: Shading = {
    ...rgbAxial,
    colorSpace: 'DeviceGray',
    function: { functionType: '2', domain: ['0', '1'], n: '1' },
  };

  const output = await savePdf(input, {
    experimentalReplaceShading: [
      { source: { shading: rgbAxial }, replacement: { shading: cmykAxial } },
      { source: { shading: rgbAxial }, replacement: { shading: grayAxial } },
    ],
  });

  expect(patternShading(output)).toEqual(cmykAxialDictionary);
});

it('warns about each pair whose source matches no shading', async () => {
  const warn = vi.spyOn(Logger, 'logWarn').mockImplementation(() => {});
  onTestFinished(() => warn.mockRestore());
  const input = await documentWithPatternShading(rgbAxialDictionary);

  await savePdf(input, {
    experimentalReplaceShading: [
      { source: { shading: rgbAxial }, replacement: { shading: cmykAxial } },
      { source: { shading: cmykAxial }, replacement: { shading: rgbAxial } },
    ],
  });

  expect(warn.mock.calls.map(([message]) => String(message))).toEqual([
    expect.stringContaining('experimentalReplaceShading[1]'),
  ]);
});

function cmykWithShadingPolicy(
  policy: CmykConfig['experimentalIfIncompatibleShadingsFound'],
): CmykConfig {
  return {
    ifUnmappedColorsFound: 'ignore',
    ifIncompatibleImagesFound: 'ignore',
    experimentalIfIncompatibleShadingsFound: policy,
    overrideMap: [],
    reserveMap: [],
    fallback: undefined,
    mapOutput: undefined,
  };
}

async function documentWithShadings(
  shadings: LiteralObject,
): Promise<PDFDocument> {
  const input = await PDFDocument.create();
  input
    .addPage([200, 200])
    .node.set(
      PDFName.of('Resources'),
      input.context.obj({ Shading: shadings }),
    );
  return input;
}

function collectWarnings(): () => string[] {
  const warn = vi.spyOn(Logger, 'logWarn').mockImplementation(() => {});
  onTestFinished(() => warn.mockRestore());
  return () => warn.mock.calls.map(([message]) => String(message));
}

const grayAxialDictionary = {
  ...rgbAxialDictionary,
  ColorSpace: 'DeviceGray',
  Function: { FunctionType: 2, Domain: [0, 1], N: 1 },
};

it('warns about the shadings whose color space is neither DeviceCMYK nor DeviceGray', async () => {
  const warnings = collectWarnings();
  const input = await documentWithShadings({
    Sh0: rgbAxialDictionary,
    Sh1: { ...rgbAxialDictionary, Coords: [0, 0, 50, 0] },
    Sh2: { ...cmykAxialDictionary, ColorSpace: 'DeviceCMYK' },
    Sh3: grayAxialDictionary,
  });

  await savePdf(input, { cmyk: cmykWithShadingPolicy('warn') });

  expect(warnings()).toEqual([
    'Shading color space is incompatible with Device CMYK: 2 shading(s) in DeviceRGB',
  ]);
});

it('fails without writing the PDF when a shading is incompatible and the policy is error', async () => {
  collectWarnings();
  const input = await documentWithShadings({ Sh0: rgbAxialDictionary });

  await expect(
    savePdf(input, { cmyk: cmykWithShadingPolicy('error') }),
  ).rejects.toThrow('1 shading(s) incompatible with Device CMYK color');
  expect(fs.existsSync(path.join(temporaryDir, 'output.pdf'))).toBe(false);
});

it.each<[string, CmykConfig | false]>([
  ['the policy is ignore', cmykWithShadingPolicy('ignore')],
  ['cmyk is disabled', false],
])('reports no shading when %s', async (_name, cmyk) => {
  const warnings = collectWarnings();
  const input = await documentWithShadings({ Sh0: rgbAxialDictionary });

  await savePdf(input, { cmyk });

  expect(warnings()).toEqual([]);
});

it('judges a replaced shading by the color space of its replacement', async () => {
  const warnings = collectWarnings();
  const input = await documentWithShadings({
    Sh0: rgbAxialDictionary,
    Sh1: grayAxialDictionary,
  });
  const grayAxial: Shading = {
    ...rgbAxial,
    colorSpace: 'DeviceGray',
    function: { functionType: '2', domain: ['0', '1'], n: '1' },
  };

  await savePdf(input, {
    cmyk: cmykWithShadingPolicy('warn'),
    experimentalReplaceShading: [
      { source: { shading: rgbAxial }, replacement: { shading: cmykAxial } },
      { source: { shading: grayAxial }, replacement: { shading: rgbAxial } },
    ],
  });

  expect(warnings()).toEqual([
    'Shading color space is incompatible with Device CMYK: 1 shading(s) in DeviceRGB',
  ]);
});

it('does not report a shading that only a soft mask uses', async () => {
  const warnings = collectWarnings();
  const input = await PDFDocument.create();
  const group = input.context.register(
    input.context.stream('', {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: [0, 0, 200, 200],
      Resources: { Shading: { Sh0: rgbAxialDictionary } },
    }),
  );
  input.addPage([200, 200]).node.set(
    PDFName.of('Resources'),
    input.context.obj({
      ExtGState: {
        G0: { SMask: { Type: 'Mask', S: 'Luminosity', G: group } },
      },
    }),
  );

  await savePdf(input, { cmyk: cmykWithShadingPolicy('warn') });

  expect(warnings()).toEqual([]);
});

it('warns about the shadings and the soft mask of a gradient with opacity in DeviceRGB', async () => {
  const warnings = collectWarnings();
  const { input } = await documentWithPatterns((document) => ({
    P8: gradientWithOpacity(document),
  }));

  await savePdf(input, { cmyk: cmykWithShadingPolicy('warn') });

  expect(warnings()).toEqual([
    'Shading color space is incompatible with Device CMYK: 2 shading(s) in DeviceRGB',
    'Soft mask color space is incompatible with Device CMYK: 1 soft mask(s) in DeviceRGB',
  ]);
});

it('judges a replaced gradient with opacity by its replacement', async () => {
  const warnings = collectWarnings();
  const { input } = await documentWithPatterns((document) => ({
    P8: gradientWithOpacity(document),
  }));

  await savePdf(input, {
    cmyk: cmykWithShadingPolicy('error'),
    experimentalReplaceShading: [
      { source: rgbMasked, replacement: grayMasked },
    ],
  });

  expect(warnings()).toEqual([]);
});

it('fails when the soft mask of a replaced gradient with opacity stays in DeviceRGB and the policy is error', async () => {
  collectWarnings();
  const { input } = await documentWithPatterns((document) => ({
    P8: gradientWithOpacity(document),
  }));
  const replacement: MaskedShading = {
    ...grayMasked,
    softMask: {
      s: 'Luminosity',
      group: { ...grayMasked.softMask.group, colorSpace: 'DeviceRGB' },
    },
  };

  await expect(
    savePdf(input, {
      cmyk: cmykWithShadingPolicy('error'),
      experimentalReplaceShading: [{ source: rgbMasked, replacement }],
    }),
  ).rejects.toThrow('1 soft mask(s) incompatible with Device CMYK color');
});

it('reports a shading that a pair cannot describe by the name of its color space', async () => {
  const warnings = collectWarnings();
  const input = await documentWithShadings({
    Sh0: {
      ...rgbAxialDictionary,
      ColorSpace: ['CalRGB', { WhitePoint: [0.9505, 1, 1.089] }],
    },
  });

  await savePdf(input, { cmyk: cmykWithShadingPolicy('warn') });

  expect(warnings()).toEqual([
    'Shading color space is incompatible with Device CMYK: 1 shading(s) in CalRGB',
  ]);
});

it('lists each distinct shading once with whether a soft mask uses it', async () => {
  const input = await PDFDocument.create();
  const grayDictionary = {
    ShadingType: 3,
    ColorSpace: 'DeviceGray',
    Coords: [50, 50, 0, 50, 50, 40.5],
    Function: { FunctionType: 2, Domain: [0, 1], N: 1 },
  };
  const softMask = input.context.register(
    input.context.stream('', {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: [0, 0, 200, 200],
      Resources: {
        Pattern: { P0: { PatternType: 2, Shading: grayDictionary } },
      },
    }),
  );
  for (const resources of [
    { Pattern: { P0: { PatternType: 2, Shading: rgbAxialDictionary } } },
    {
      Pattern: { P0: { PatternType: 2, Shading: rgbAxialDictionary } },
      ExtGState: {
        G0: { SMask: { Type: 'Mask', S: 'Luminosity', G: softMask } },
      },
    },
  ]) {
    input
      .addPage([200, 200])
      .node.set(PDFName.of('Resources'), input.context.obj(resources));
  }
  const listOutput = path.join(temporaryDir, 'lists', 'shadings.json');

  await savePdf(input, {
    experimentalReplaceShading: [
      { source: { shading: rgbAxial }, replacement: { shading: cmykAxial } },
    ],
    experimentalShadingListOutput: listOutput,
  });

  expect(JSON.parse(fs.readFileSync(listOutput, 'utf8'))).toEqual([
    { shading: rgbAxial, inSoftMask: false },
    {
      shading: {
        shadingType: '3',
        colorSpace: 'DeviceGray',
        coords: ['50', '50', '0', '50', '50', '40.5'],
        function: { functionType: '2', domain: ['0', '1'], n: '1' },
      },
      inSoftMask: true,
    },
  ]);
});

function softMaskState(group: PDFRef): LiteralObject {
  return { SMask: { Type: 'Mask', S: 'Luminosity', G: group } };
}

function softMaskGroup(
  input: PDFDocument,
  otherResources: (group: PDFRef) => LiteralObject,
): PDFRef {
  const group = input.context.nextRef();
  input.context.assign(
    group,
    input.context.stream('', {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: [0, 0, 200, 200],
      Resources: {
        Pattern: { P0: { PatternType: 2, Shading: rgbAxialDictionary } },
        ...otherResources(group),
      },
    }),
  );
  return group;
}

function softMaskGroupShading(document: PDFDocument, group: PDFRef): Plain {
  return plain(
    document,
    document.context
      .lookup(group, PDFStream)
      .dict.lookup(PDFName.of('Resources'), PDFDict)
      .lookup(PDFName.of('Pattern'), PDFDict)
      .lookup(PDFName.of('P0'), PDFDict)
      .get(PDFName.of('Shading')),
  );
}

it('replaces a shading in a soft mask whose own graphics state refers back to the soft mask', async () => {
  const input = await PDFDocument.create();
  const group = softMaskGroup(input, (self) => ({
    ExtGState: { G0: softMaskState(self) },
  }));
  input
    .addPage([200, 200])
    .node.set(
      PDFName.of('Resources'),
      input.context.obj({ ExtGState: { G0: softMaskState(group) } }),
    );

  const output = await savePdf(input, {
    experimentalReplaceShading: [
      { source: { shading: rgbAxial }, replacement: { shading: cmykAxial } },
    ],
  });

  expect(softMaskGroupShading(output, group)).toEqual(cmykAxialDictionary);
});

it('lists and replaces once a shading in a soft mask that two graphics states share', async () => {
  const input = await PDFDocument.create();
  const group = softMaskGroup(input, () => ({}));
  input.addPage([200, 200]).node.set(
    PDFName.of('Resources'),
    input.context.obj({
      ExtGState: { G0: softMaskState(group), G1: softMaskState(group) },
    }),
  );
  const grayAxial: Shading = {
    ...rgbAxial,
    colorSpace: 'DeviceGray',
    function: { functionType: '2', domain: ['0', '1'], n: '1' },
  };
  const listOutput = path.join(temporaryDir, 'shadings.json');

  const output = await savePdf(input, {
    experimentalReplaceShading: [
      { source: { shading: rgbAxial }, replacement: { shading: cmykAxial } },
      { source: { shading: cmykAxial }, replacement: { shading: grayAxial } },
    ],
    experimentalShadingListOutput: listOutput,
  });

  expect({
    list: JSON.parse(fs.readFileSync(listOutput, 'utf8')),
    shading: softMaskGroupShading(output, group),
  }).toEqual({
    list: [{ shading: rgbAxial, inSoftMask: true }],
    shading: cmykAxialDictionary,
  });
});

it('writes the shading list and keeps the shadings when no pair is given', async () => {
  const input = await documentWithPatternShading(rgbAxialDictionary);
  const before = patternShading(input);
  const listOutput = path.join(temporaryDir, 'shadings.json');

  const output = await savePdf(input, {
    experimentalShadingListOutput: listOutput,
  });

  expect({
    list: JSON.parse(fs.readFileSync(listOutput, 'utf8')),
    shading: patternShading(output),
  }).toEqual({
    list: [{ shading: rgbAxial, inSoftMask: false }],
    shading: before,
  });
});

it.each([
  [
    'a color space other than the device color spaces',
    { ColorSpace: ['CalRGB', { WhitePoint: [0.9505, 1, 1.089] }] },
  ],
  [
    'a function type other than 2, 3 and 4',
    {
      Function: {
        FunctionType: 0,
        Domain: [0, 1],
        Range: [0, 1, 0, 1, 0, 1],
        Size: [2],
        BitsPerSample: 8,
      },
    },
  ],
  [
    'a function entry outside the specification',
    {
      Function: {
        FunctionType: 2,
        Domain: [0, 1],
        C0: [1, 1, 1],
        C1: [0, 1, 1],
        N: 1,
        Extra: 1,
      },
    },
  ],
  ['a shading entry outside the specification', { Extra: 1 }],
  ['a shading type other than 1, 2 and 3', { ShadingType: 4 }],
  [
    'a number of colors that contradicts the color space',
    { ColorSpace: 'DeviceCMYK' },
  ],
])(
  'neither lists nor replaces a shading with %s',
  async (_name, difference) => {
    const input = await documentWithPatternShading({
      ...rgbAxialDictionary,
      ...difference,
    });
    const before = patternShading(input);
    const listOutput = path.join(temporaryDir, 'shadings.json');

    const output = await savePdf(input, {
      experimentalReplaceShading: [
        { source: { shading: rgbAxial }, replacement: { shading: cmykAxial } },
      ],
      experimentalShadingListOutput: listOutput,
    });

    expect({
      list: JSON.parse(fs.readFileSync(listOutput, 'utf8')),
      shading: patternShading(output),
    }).toEqual({ list: [], shading: before });
  },
);

const stitchingFunction: ShadingFunction = {
  functionType: '3',
  domain: ['0', '1'],
  functions: [
    {
      functionType: '2',
      domain: ['0', '1'],
      c0: ['1', '1', '1'],
      c1: ['1', '0', '1'],
      n: '1',
    },
    {
      functionType: '4',
      domain: ['0', '1'],
      range: ['0', '1', '0', '1', '0', '1'],
      stream: '{pop 0 1 1}',
    },
  ],
  bounds: ['0.5'],
  encode: ['0', '1', '0', '1'],
};

const stitched: Shading = {
  shadingType: '2',
  colorSpace: 'DeviceRGB',
  coords: ['0', '0', '100', '0'],
  function: stitchingFunction,
};

const calculatorFunction: FunctionBasedShadingFunction = {
  functionType: '4',
  range: ['0', '1', '0', '1', '0', '1', '0', '1'],
  stream: '{pop 0 0 0}',
};

const functionBased: Shading = {
  shadingType: '1',
  colorSpace: 'DeviceCMYK',
  background: ['0', '0', '0', '0'],
  bbox: ['0', '0', '100', '100'],
  antiAlias: false,
  matrix: ['1', '0', '0', '1', '0', '0'],
  function: calculatorFunction,
};

it('accepts pairs that use every shading type, function type and optional entry', () => {
  const radial: Shading = {
    ...rgbAxial,
    shadingType: '3',
    coords: ['50', '50', '0', '50', '50', '40'],
    domain: ['0', '1'],
  };
  const pairs: ShadingReplacementPair[] = [
    { source: { shading: rgbAxial }, replacement: { shading: cmykAxial } },
    { source: { shading: radial }, replacement: { shading: stitched } },
    {
      source: { shading: rgbFunctionBased },
      replacement: { shading: functionBased },
    },
    { source: { shading: functionBased }, replacement: { shading: stitched } },
    { source: rgbMasked, replacement: grayMasked },
  ];

  expect(parsePairs(pairs)).toBe(true);
});

it.each([
  ['0', { c0: ['0.5'] }],
  ['1', { c1: ['0.5'] }],
])(
  'accepts a function of one output value that gives the color at the input value %s alone',
  (_input, color) => {
    const grayAxial = {
      ...rgbAxial,
      colorSpace: 'DeviceGray',
      function: { functionType: '2', domain: ['0', '1'], ...color, n: '1' },
    };

    expect(
      parsePairs([
        { source: { shading: rgbAxial }, replacement: { shading: grayAxial } },
      ]),
    ).toBe(true);
  },
);

const withFunction = (changes: Record<string, unknown>) => ({
  ...cmykAxial,
  function: { ...cmykFunction, ...changes },
});

const cmykFunctionWith = (color: Record<string, unknown>) => ({
  ...cmykAxial,
  function: { functionType: '2', domain: ['0', '1'], ...color, n: '1' },
});

it.each([
  ['a number in exponent notation', withFunction({ n: '1e0' })],
  [
    'a number given as a JavaScript number',
    { ...cmykAxial, coords: [0, 0, 100, 0] },
  ],
  [
    'an entry outside the specification',
    withFunction({ filter: 'FlateDecode' }),
  ],
  [
    'an entry of another shading type',
    { ...cmykAxial, matrix: ['1', '0', '0', '1', '0', '0'] },
  ],
  [
    'a color space other than the device color spaces',
    { ...cmykAxial, colorSpace: 'CalRGB' },
  ],
  ['a shading type other than 1, 2 and 3', { ...cmykAxial, shadingType: '4' }],
  [
    'a function type other than 2, 3 and 4',
    withFunction({ functionType: '0' }),
  ],
  [
    'fewer coordinates than the shading type takes',
    { ...cmykAxial, coords: ['0', '0', '100'] },
  ],
  ['one extend flag', { ...cmykAxial, extend: [true] }],
  [
    'a color count that contradicts the color space',
    withFunction({ c0: ['0', '0', '0'] }),
  ],
  [
    'four color components at the input value 0 and the default one at 1',
    cmykFunctionWith({ c0: ['0', '0', '0', '0'] }),
  ],
  [
    'four color components at the input value 1 and the default one at 0',
    cmykFunctionWith({ c1: ['1', '0', '0', '0'] }),
  ],
  [
    'a background that contradicts the color space',
    { ...cmykAxial, background: ['0', '0', '0'] },
  ],
  [
    'bounds that do not separate the stitched functions',
    { ...stitched, function: { ...stitchingFunction, bounds: [] } },
  ],
  [
    'a function array whose length is not the number of color components',
    {
      ...cmykAxial,
      function: [{ functionType: '2', domain: ['0', '1'], n: '1' }],
    },
  ],
  ['a function-based shading in place of an axial shading', functionBased],
])('rejects a pair with %s', (_name, replacement) => {
  expect(
    parsePairs([
      { source: { shading: rgbAxial }, replacement: { shading: replacement } },
    ]),
  ).toBe(false);
});

it.each<[string, PaintedShading, PaintedShading]>([
  ['a soft mask where the source has none', { shading: rgbAxial }, grayMasked],
  ['no soft mask where the source has one', rgbMasked, { shading: cmykAxial }],
])('rejects a pair whose replacement has %s', (_name, source, replacement) => {
  expect(parsePairs([{ source, replacement }])).toBe(false);
});

it.each([
  [
    'a function range that contradicts the color space',
    {
      ...functionBased,
      function: {
        ...calculatorFunction,
        range: ['0', '1', '0', '1', '0', '1'],
      },
    },
  ],
  ['a one-input function', { ...functionBased, function: cmykFunction }],
  [
    'the domain of the shading',
    { ...functionBased, domain: ['0', '1', '0', '1'] },
  ],
  [
    'the domain of the function',
    {
      ...functionBased,
      function: { ...calculatorFunction, domain: ['0', '1', '0', '1'] },
    },
  ],
])(
  'rejects a pair whose function-based shading has %s',
  (_name, replacement) => {
    expect(
      parsePairs([
        {
          source: { shading: rgbFunctionBased },
          replacement: { shading: replacement },
        },
      ]),
    ).toBe(false);
  },
);

const withGroup = (changes: Record<string, unknown>) => ({
  ...grayMasked,
  softMask: {
    ...grayMasked.softMask,
    group: { ...grayMasked.softMask.group, ...changes },
  },
});

it.each([
  [
    'a soft mask of a subtype other than Luminosity',
    { ...grayMasked, softMask: { ...grayMasked.softMask, s: 'Alpha' } },
  ],
  [
    'a group color space other than the device color spaces',
    withGroup({ colorSpace: 'CalRGB' }),
  ],
  ['a group entry outside the described ones', withGroup({ bbox: ['0'] })],
  ['a matrix of the pattern', { ...grayMasked, matrix: ['1', '0', '0', '1'] }],
  [
    'a function-based color shading in place of an axial one',
    { ...grayMasked, shading: functionBased },
  ],
  [
    'a function-based mask shading in place of an axial one',
    withGroup({ shading: functionBased }),
  ],
])(
  'rejects a pair whose gradient with opacity has %s',
  (_name, replacement) => {
    expect(parsePairs([{ source: rgbMasked, replacement }])).toBe(false);
  },
);
