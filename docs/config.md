# Config Reference

The configuration files `vivliostyle.config.js` and `vivliostyle.config.json` accept the [`VivliostyleConfigSchema`](#vivliostyleconfigschema) for configuring the Vivliostyle CLI. You can reference the configuration's type scheme from TypeScript files.

```ts
import { VivliostyleConfigSchema } from '@vivliostyle/cli';
```

Alternatively, you can use the `defineConfig` helper function to define the configuration.

```ts
import { defineConfig } from '@vivliostyle/cli';

export default defineConfig({ ... });
```

## Config API

<!-- START config API -->
### VivliostyleConfigSchema

#### Type definition

```ts
type VivliostyleConfigSchema =
  | BuildTask[]
  | BuildTask;
```

### BuildTask

#### Properties

- `BuildTask`

  - `entry`: (string | [ContentsEntryConfig](#contentsentryconfig) | [CoverEntryConfig](#coverentryconfig) | [ArticleEntryConfig](#articleentryconfig))[] | [ArticleEntryConfig](#articleentryconfig) | string  
    Entry file(s) of the document.

  - `title`: string  
    Title of the document.

  - `author`: string  
    Author of the document.

  - `theme`: ([ThemeConfig](#themeconfig) | string)[] | [ThemeConfig](#themeconfig) | string  
    Theme package path(s) or URL(s) of the CSS file.

  - `entryContext`: string  
    Directory containing the referenced entry file(s).

  - `output`: ([OutputConfig](#outputconfig) | string)[] | [OutputConfig](#outputconfig) | string  
    Output options.

  - `workspaceDir`: string  
    Directory where intermediate files (e.g., manuscript HTMLs, publication.json) are saved. (default: `.vivliostyle`)

  - ~~`includeAssets`~~ _Deprecated_  
    Use `copyAsset.includes` instead.

  - `copyAsset`: [CopyAssetConfig](#copyassetconfig)  
    Options for asset files to be copied when exporting output.

  - `size`: string  
    PDF output size. (default: `letter`)
    - Preset: `A5`, `A4`, `A3`, `B5`, `B4`, `JIS-B5`, `JIS-B4`, `letter`, `legal`, `ledger`
    - Custom (comma-separated): `182mm,257mm` or `8.5in,11in`

  - ~~`pressReady`~~ _Deprecated_  
    This option is deprecated and may be removed in a future major release. See https://github.com/vivliostyle/vivliostyle-cli/issues/949

  - `pdfPostprocess`: [PdfPostprocessConfig](#pdfpostprocessconfig)  
    PDF post-processing options.
    When both pdfPostprocess and legacy options (pressReady, preflight, etc.) are specified,
    pdfPostprocess takes precedence.

  - `language`: string  
    Language of the document.

  - `readingProgression`: "ltr" | "rtl"  
    Specifies the reading progression of the document.
    This is typically determined automatically by the CSS writing-mode.
    Use this option only if explicit configuration is needed.

  - `toc`: [TocConfig](#tocconfig) | boolean | string  
    Options for Table of Contents (ToC) documents.

  - ~~`tocTitle`~~ _Deprecated_  
    Use `toc.title` instead

  - `cover`: [CoverConfig](#coverconfig) | string  
    Options for cover images and cover page documents.

  - `timeout`: number  
    Timeout limit for waiting for the Vivliostyle process (in ms). (default: `300000`)

  - `documentProcessor`: (option: import("@vivliostyle/vfm").StringifyMarkdownOptions, metadata: import("@vivliostyle/vfm").Metadata) => import("unified").Processor  
    Custom function to provide a unified Processor for converting the source document to HTML.

  - `documentMetadataReader`: (content: string) => import("@vivliostyle/vfm").Metadata  
    Custom function to extract metadata from the source document content.

  - `vfm`: [VfmConfig](#vfmconfig)  
    Options for converting Markdown into a stringified format (HTML).

  - `css`: [CssConfig](#cssconfig)  
    Options for CSS processing.

  - `image`: string  
    Docker image used for rendering.

  - ~~`http`~~ _Deprecated_  
    This option is enabled by default, and the file protocol is no longer supported.

  - `viewer`: string  
    URL of a custom viewer to display content instead of the default Vivliostyle CLI viewer.
    Useful for using a custom viewer with staging features (e.g., `https://vivliostyle.vercel.app/`).

  - `viewerParam`: string  
    Parameters for the Vivliostyle viewer (e.g., `allowScripts=false&pixelRatio=16`).

  - `browser`: string  
    Specify a browser type and version to launch the Vivliostyle viewer.

  - `base`: string  
    Base path of the served documents. (default: `/vivliostyle`)

  - `server`: [ServerConfig](#serverconfig)  
    Options for the preview server.

  - `static`: {[key: (string)]: (string)[] | string}  
    Specifies static files to be served by the preview server.
    ```js
    export default {
      static: {
        '/static': 'path/to/static',
        '/': ['root1', 'root2'],
      },
    };
    ```

  - `temporaryFilePrefix`: string  
    Prefix for temporary file names.

  - `vite`: import("vite").UserConfig  
    Configuration options for the Vite server.

  - `viteConfigFile`: string | boolean  
    Path to the Vite config file.
    If a falsy value is provided, Vivliostyle CLI ignores the existing Vite config file.

#### Type definition

```ts
type BuildTask = {
  entry:
    | (
        | string
        | ContentsEntryConfig
        | CoverEntryConfig
        | ArticleEntryConfig
      )[]
    | ArticleEntryConfig
    | string;
  title?: string;
  author?: string;
  theme?:
    | (ThemeConfig | string)[]
    | ThemeConfig
    | string;
  entryContext?: string;
  output?:
    | (OutputConfig | string)[]
    | OutputConfig
    | string;
  workspaceDir?: string;
  includeAssets?: string[] | string;
  copyAsset?: CopyAssetConfig;
  size?: string;
  pressReady?: boolean;
  pdfPostprocess?: PdfPostprocessConfig;
  language?: string;
  readingProgression?: "ltr" | "rtl";
  toc?: TocConfig | boolean | string;
  tocTitle?: string;
  cover?: CoverConfig | string;
  timeout?: number;
  documentProcessor?: (
    option: import("@vivliostyle/vfm").StringifyMarkdownOptions,
    metadata: import("@vivliostyle/vfm").Metadata,
  ) => import("unified").Processor;
  documentMetadataReader?: (
    content: string,
  ) => import("@vivliostyle/vfm").Metadata;
  vfm?: VfmConfig;
  css?: CssConfig;
  image?: string;
  http?: boolean;
  viewer?: string;
  viewerParam?: string;
  browser?: string;
  base?: string;
  server?: ServerConfig;
  static?: {
    [key: string]: string[] | string;
  };
  temporaryFilePrefix?: string;
  vite?: import("vite").UserConfig;
  viteConfigFile?: string | boolean;
};
```

### ContentsEntryConfig

#### Properties

- `ContentsEntryConfig`

  - `rel`: "contents"

  - `path`: string

  - `output`: string

  - `title`: string

  - `theme`: ([ThemeConfig](#themeconfig) | string)[] | [ThemeConfig](#themeconfig) | string

  - `pageBreakBefore`: "left" | "right" | "recto" | "verso"  
    Specifies the page break position before this document.
    Useful for determining which side the first page of the document should be placed on in a two-page spread.

  - `pageCounterReset`: number  
    Resets the starting page number of this document to the specified integer.
    Useful for controlling page numbers when including a page.

#### Type definition

```ts
type ContentsEntryConfig = {
  rel: "contents";
  path?: string;
  output?: string;
  title?: string;
  theme?:
    | (ThemeConfig | string)[]
    | ThemeConfig
    | string;
  pageBreakBefore?:
    | "left"
    | "right"
    | "recto"
    | "verso";
  pageCounterReset?: number;
};
```

### ThemeConfig

#### Properties

- `ThemeConfig`

  - `specifier`: string  
    The specifier name for importing the theme package or the path to a CSS file.
    - An npm-style package argument is allowed (e.g., `@vivliostyle/theme-academic@1`, `./local-pkg`).
    - A URL or a local path to a CSS file is allowed (e.g., `./style.css`, `https://example.com/style.css`).

  - `import`: (string)[] | string  
    The path(s) to the CSS file(s) to import from the package.
    Specify this if you want to import files other than the default.

#### Type definition

```ts
type ThemeConfig = {
  specifier: string;
  import?: string[] | string;
};
```

### CoverEntryConfig

#### Properties

- `CoverEntryConfig`

  - `rel`: "cover"

  - `path`: string

  - `output`: string

  - `title`: string

  - `theme`: ([ThemeConfig](#themeconfig) | string)[] | [ThemeConfig](#themeconfig) | string

  - `imageSrc`: string

  - `imageAlt`: string

  - `pageBreakBefore`: "left" | "right" | "recto" | "verso"  
    Specifies the page break position before this document.
    Useful for determining which side the first page of the document should be placed on in a two-page spread.

#### Type definition

```ts
type CoverEntryConfig = {
  rel: "cover";
  path?: string;
  output?: string;
  title?: string;
  theme?:
    | (ThemeConfig | string)[]
    | ThemeConfig
    | string;
  imageSrc?: string;
  imageAlt?: string;
  pageBreakBefore?:
    | "left"
    | "right"
    | "recto"
    | "verso";
};
```

### ArticleEntryConfig

#### Properties

- `ArticleEntryConfig`

  - `path`: string

  - `output`: string

  - `title`: string

  - `theme`: ([ThemeConfig](#themeconfig) | string)[] | [ThemeConfig](#themeconfig) | string

  - `encodingFormat`: string

  - `rel`: (string)[] | string

  - `documentProcessor`: (option: import("@vivliostyle/vfm").StringifyMarkdownOptions, metadata: import("@vivliostyle/vfm").Metadata) => import("unified").Processor  
    Custom function to provide a unified Processor for converting the source document to HTML.

  - `documentMetadataReader`: (content: string) => import("@vivliostyle/vfm").Metadata  
    Custom function to extract metadata from the source document content.

#### Type definition

```ts
type ArticleEntryConfig = {
  path: string;
  output?: string;
  title?: string;
  theme?:
    | (ThemeConfig | string)[]
    | ThemeConfig
    | string;
  encodingFormat?: string;
  rel?: string[] | string;
  documentProcessor?: (
    option: import("@vivliostyle/vfm").StringifyMarkdownOptions,
    metadata: import("@vivliostyle/vfm").Metadata,
  ) => import("unified").Processor;
  documentMetadataReader?: (
    content: string,
  ) => import("@vivliostyle/vfm").Metadata;
};
```

### OutputConfig

#### Properties

- `OutputConfig`

  - `path`: string  
    Specifies the output file name or directory. (default: `<title>.pdf`)

  - `format`: "pdf" | "epub" | "webpub"  
    Specifies the output format.

  - ~~`renderMode`~~ _Deprecated_  
    If set to `docker`, Vivliostyle will render the PDF using a Docker container. (default: `local`)
    `renderMode: docker` is deprecated and may be removed in a future major release. See https://github.com/vivliostyle/vivliostyle-cli/issues/823

  - ~~`preflight`~~ _Deprecated_  
    `press-ready` and `press-ready-local` are deprecated and may be removed in a future major release. See https://github.com/vivliostyle/vivliostyle-cli/issues/949

  - ~~`preflightOption`~~ _Deprecated_  
    This option is deprecated together with `preflight` and may be removed in a future major release. See https://github.com/vivliostyle/vivliostyle-cli/issues/949

  - `pdfPostprocess`: [PdfPostprocessConfig](#pdfpostprocessconfig)  
    PDF post-processing options.
    When both pdfPostprocess and legacy options (pressReady, preflight, etc.) are specified,
    pdfPostprocess takes precedence.

#### Type definition

```ts
type OutputConfig = {
  path: string;
  format?: "pdf" | "epub" | "webpub";
  renderMode?: "local" | "docker";
  preflight?:
    | "press-ready"
    | "press-ready-local";
  preflightOption?: string[];
  pdfPostprocess?: PdfPostprocessConfig;
};
```

### PdfPostprocessConfig

PDF post-processing options.
When both pdfPostprocess and legacy options (pressReady, preflight, etc.) are specified,
pdfPostprocess takes precedence.

#### Properties

- `PdfPostprocessConfig`

  - ~~`preflight`~~ _Deprecated_  
    Apply the process to generate a print-ready PDF.
    `press-ready` and `press-ready-local` are deprecated and may be removed in a future major release. See https://github.com/vivliostyle/vivliostyle-cli/issues/949

  - ~~`preflightOption`~~ _Deprecated_  
    Options for the preflight process (e.g., `gray-scale`, `enforce-outline`).
    Refer to the press-ready documentation for more information: [press-ready](https://github.com/vibranthq/press-ready)
    This option is deprecated together with `preflight` and may be removed in a future major release. See https://github.com/vivliostyle/vivliostyle-cli/issues/949

  - `cmyk`: boolean | [CmykConfig](#cmykconfig)  
    Convert device-cmyk() colors to CMYK in the output PDF.
    Can be a boolean or a config object with options such as reserveMap,
    fallback, ifUnmappedColorsFound, and ifIncompatibleImagesFound.

  - `replaceImage`: ([ReplaceImageEntry](#replaceimageentry) | [ReplaceFunction](#replacefunction) | [ImageConversionReplacement](#imageconversionreplacement))[]  
    Replace images in the output PDF.
    Each entry specifies source and replacement paths, combines a source path
    with a replacement function or color conversion, or applies one to every
    replaceable image.

  - `defaultRgbProfile`: string  
    Path to an RGB ICC profile declared as the `DefaultRGB` color space
    in the resource dictionaries of the output PDF.
    DeviceRGB colors are then interpreted through this profile.

  - `pdfx`: [PdfxConfig](#pdfxconfig)  
    Label the output PDF as PDF/X: write the identification metadata of the
    given conformance level, the output intent, and the file identifier.
    This is a label only: the content is neither converted nor checked, and
    conformance of the content is the author's responsibility.

  - `experimentalReplaceShading`: ([ShadingReplacementPair](#shadingreplacementpair))[]  
    Replace shadings in the output PDF, which is what CSS and SVG gradients
    become. Each painted shading that equals the source of a pair is rewritten
    into the replacement of the first such pair.
    Shadings of types 1, 2 and 3 in a device color space, with functions of
    types 2, 3 and 4, take part; other shadings are left as they are.
    This option is experimental and may change in any release.

  - `experimentalShadingListOutput`: string  
    Output the shadings found in the PDF to a JSON file at the specified path.
    Each item holds a painted shading in the form of a pair source, and
    `inSoftMask`, which tells whether it is used inside a soft mask.
    This option is experimental and may change in any release.

#### Type definition

```ts
type PdfPostprocessConfig = {
  preflight?:
    | "press-ready"
    | "press-ready-local";
  preflightOption?: string[];
  cmyk?: boolean | CmykConfig;
  replaceImage?: (
    | ReplaceImageEntry
    | ReplaceFunction
    | ImageConversionReplacement
  )[];
  defaultRgbProfile?: string;
  pdfx?: PdfxConfig;
  experimentalReplaceShading?: ShadingReplacementPair[];
  experimentalShadingListOutput?: string;
};
```

### CmykConfig

#### Properties

- `CmykConfig`

  - ~~`overrideMap`~~ _Deprecated_  
    Use fallback instead.
    Each entry is a tuple of [rgb, {c, m, y, k}] that overrides the color mapping.
    RGB can be an object {r, g, b} with integers (0-10000) or a hex color string (e.g. "#ff0000").

  - `fallback`: import("@vivliostyle/cli").CmykConvertFunction | [CmykConversion](#cmykconversion)  
    Conversion applied to RGB colors not covered by the regular mapping.
    Accepts a custom function or a color conversion created by a fallback factory.
    RGB and CMYK channel values are integers on a 0-10000 scale.
    Return null from a custom function to leave the color unmapped.
    Exceptions and invalid return values fail the build.

  - `reserveMap`: ("{tuple(Array)}")[]  
    Pre-register RGB to CMYK color mappings for use in SVG or other non-CSS contexts.
    Each entry is a tuple of [rgb, {c, m, y, k}].
    RGB can be an object {r, g, b} with integers (0-10000) or a hex color string (e.g. "#ff0000").

  - ~~`warnUnmapped`~~ _Deprecated_  
    Use `ifUnmappedColorsFound` instead.
    `true` corresponds to `"warn"` and `false` to `"ignore"`.
    When both are specified, `ifUnmappedColorsFound` takes precedence.

  - `ifUnmappedColorsFound`: "warn" | "error" | "ignore"  
    What to do when RGB colors not mapped to CMYK are encountered:
    log a warning, fail the build, or do nothing. (default: warn)

  - `ifIncompatibleImagesFound`: "warn" | "error" | "ignore"  
    What to do when the replaceImage scan encounters images whose color
    spaces are not DeviceCMYK or DeviceGray: log a warning, fail the build,
    or do nothing. (default: warn)

  - `experimentalIfIncompatibleShadingsFound`: "warn" | "error" | "ignore"  
    What to do when the PDF has shadings outside soft masks, or soft
    masks of gradients with opacity, whose color spaces are not
    DeviceCMYK or DeviceGray: log a warning, fail the build, or do
    nothing. (default: warn)
    This option is experimental and may change in any release.

  - `mapOutput`: string  
    Output the CMYK color map to a JSON file at the specified path.
    Colors converted by the fallback function are not included.

#### Type definition

```ts
type CmykConfig = {
  overrideMap?: "{tuple(Array)}"[];
  fallback?:
    | import("@vivliostyle/cli").CmykConvertFunction
    | CmykConversion;
  reserveMap?: "{tuple(Array)}"[];
  warnUnmapped?: boolean;
  ifUnmappedColorsFound?:
    | "warn"
    | "error"
    | "ignore";
  ifIncompatibleImagesFound?:
    | "warn"
    | "error"
    | "ignore";
  experimentalIfIncompatibleShadingsFound?:
    | "warn"
    | "error"
    | "ignore";
  mapOutput?: string;
};
```

### CmykConversion

RGB to CMYK color conversion created by a fallback factory.

#### Type definition

```ts
type CmykConversion =
  | {
      kind: "builtin";
      destination:
        | "DeviceGray"
        | "DeviceCMYK";
      inputProfile?: string;
    }
  | {
      kind: "icc";
      inputProfile?: string;
      outputProfile: string;
    };
```

### ReplaceImageEntry

#### Properties

- `ReplaceImageEntry`

  - `source`: string | RegExp  
    Path to the source image file, or a RegExp pattern to match multiple files.

  - `replacement`: string | [ReplaceFunction](#replacefunction) | [ImageConversionReplacement](#imageconversionreplacement)  
    Path to the replacement image file, a replacement function or color conversion, or when source is a RegExp with a string replacement, a pattern supporting $1, $2, etc. for captured groups.

#### Type definition

```ts
type ReplaceImageEntry = {
  source: string | RegExp;
  replacement:
    | string
    | ReplaceFunction
    | ImageConversionReplacement;
};
```

### ReplaceFunction

Function that receives the current image and its MuPDF module, then returns an owned replacement image or null to decline the current match and continue to the next replacement candidate.

#### Type definition

```ts
type ReplaceFunction =
  import("@vivliostyle/cli").ReplaceFunction;
```

### ImageConversionReplacement

Image color conversion created by a replacement factory.

#### Type definition

```ts
type ImageConversionReplacement =
  | {
      kind: "builtin";
      destination:
        | "DeviceGray"
        | "DeviceRGB"
        | "DeviceCMYK";
      inputProfile?: string;
      source?: never;
      replacement?: never;
    }
  | {
      kind: "icc";
      inputProfile?: string;
      outputProfile: string;
      source?: never;
      replacement?: never;
    };
```

### PdfxConfig

Label the output PDF as PDF/X: write the identification metadata of the
given conformance level, the output intent, and the file identifier.
This is a label only: the content is neither converted nor checked, and
conformance of the content is the author's responsibility.

#### Properties

- `PdfxConfig`

  - `version`: "X-4" | "X-1a:2003"  
    PDF/X conformance level written as the identification metadata:
    XMP for X-4, document information entries for X-1a:2003.

  - `outputIntent`: string  
    Path to the ICC profile embedded as the PDF/X output intent.

#### Type definition

```ts
type PdfxConfig = {
  version: "X-4" | "X-1a:2003";
  outputIntent: string;
};
```

### ShadingReplacementPair

A painted shading and the one that replaces it. Each property of a
shading holds the PDF entry of the same name, and a property that is
absent stands for an entry that is absent. Numbers are written as
decimal strings such as `"0.5"`, and are compared as decimal numbers.

#### Properties

- `ShadingReplacementPair`

  - `source`: {shading: [ShadingType1](#shadingtype1) | [ShadingType2](#shadingtype2) | [ShadingType3](#shadingtype3); softMask?: [ShadingSoftMask](#shadingsoftmask)}  
    The painted shading to replace. One in the PDF matches when it has
    the same entries with the same values: an entry that is present
    with its default value differs from an absent entry, and a shading
    painted through a soft mask differs from one painted on its own.

  - `replacement`: {shading: [ShadingType1](#shadingtype1) | [ShadingType2](#shadingtype2) | [ShadingType3](#shadingtype3); softMask?: [ShadingSoftMask](#shadingsoftmask)}  
    The painted shading whose entries are written in place of those of the matched one.

#### Type definition

```ts
type ShadingReplacementPair = {
  source: {
    shading:
      | ShadingType1
      | ShadingType2
      | ShadingType3;
    softMask?: ShadingSoftMask;
  };
  replacement: {
    shading:
      | ShadingType1
      | ShadingType2
      | ShadingType3;
    softMask?: ShadingSoftMask;
  };
};
```

### ShadingType1

A PDF function-based shading (`ShadingType` 1). Its `Domain` tells
where the shading is displayed: it takes no part in the comparison and
is kept when the shading is replaced.

#### Properties

- `ShadingType1`

  - `shadingType`: "1"

  - `colorSpace`: "DeviceGray" | "DeviceRGB" | "DeviceCMYK"  
    `ColorSpace`: the name of a device color space.

  - `background`: (string)[]  
    `Background`: the color components of the background color.

  - `bbox`: (string)[]  
    `BBox`: the left, bottom, right and top of the bounding box.

  - `antiAlias`: boolean  
    `AntiAlias`.

  - `matrix`: (string)[]  
    `Matrix`: the transformation from the domain to the target coordinate space.

  - `function`: [FunctionBasedShadingFunction](#functionbasedshadingfunction) | ([FunctionBasedShadingFunction](#functionbasedshadingfunction))[]  
    `Function`: one function that outputs every color component, or an
    array of functions that output one color component each.

#### Type definition

```ts
type ShadingType1 = {
  shadingType: "1";
  colorSpace:
    | "DeviceGray"
    | "DeviceRGB"
    | "DeviceCMYK";
  background?: string[];
  bbox?: string[];
  antiAlias?: boolean;
  matrix?: string[];
  function:
    | FunctionBasedShadingFunction
    | FunctionBasedShadingFunction[];
};
```

### FunctionBasedShadingFunction

The PostScript calculator function (`FunctionType` 4) of a function-based
shading. Its `Domain` tells where the shading is displayed: it takes no
part in the comparison and is kept when the shading is replaced.

#### Properties

- `FunctionBasedShadingFunction`

  - `functionType`: "4"

  - `range`: (string)[]  
    `Range`: the lower and upper limit of each output value.

  - `stream`: string  
    The decoded stream data: the PostScript calculator code including its
    outermost braces.

#### Type definition

```ts
type FunctionBasedShadingFunction = {
  functionType: "4";
  range: string[];
  stream: string;
};
```

### ShadingType2

A PDF axial shading (`ShadingType` 2).

#### Properties

- `ShadingType2`

  - `shadingType`: "2"

  - `colorSpace`: "DeviceGray" | "DeviceRGB" | "DeviceCMYK"  
    `ColorSpace`: the name of a device color space.

  - `background`: (string)[]  
    `Background`: the color components of the background color.

  - `bbox`: (string)[]  
    `BBox`: the left, bottom, right and top of the bounding box.

  - `antiAlias`: boolean  
    `AntiAlias`.

  - `coords`: (string)[]  
    `Coords`: the starting and ending coordinates of the axis.

  - `domain`: (string)[]  
    `Domain`: the limiting values of the parametric variable.

  - `function`: [ShadingFunction](#shadingfunction) | ([ShadingFunction](#shadingfunction))[]  
    `Function`: one function that outputs every color component, or an
    array of functions that output one color component each.

  - `extend`: (boolean)[]  
    `Extend`: whether to extend the shading beyond its start and its end.

#### Type definition

```ts
type ShadingType2 = {
  shadingType: "2";
  colorSpace:
    | "DeviceGray"
    | "DeviceRGB"
    | "DeviceCMYK";
  background?: string[];
  bbox?: string[];
  antiAlias?: boolean;
  coords: string[];
  domain?: string[];
  function:
    | ShadingFunction
    | ShadingFunction[];
  extend?: boolean[];
};
```

### ShadingFunction

A function that gives the colors of a shading.

#### Type definition

```ts
type ShadingFunction =
  | ShadingFunctionType2
  | ShadingFunctionType3
  | ShadingFunctionType4;
```

### ShadingFunctionType2

A PDF exponential interpolation function (`FunctionType` 2).

#### Properties

- `ShadingFunctionType2`

  - `functionType`: "2"

  - `domain`: (string)[]  
    `Domain`: the lower and upper limit of each input value.

  - `range`: (string)[]  
    `Range`: the lower and upper limit of each output value.

  - `c0`: (string)[]  
    `C0`: the output values at the input value 0.

  - `c1`: (string)[]  
    `C1`: the output values at the input value 1.

  - `n`: string  
    `N`: the interpolation exponent.

#### Type definition

```ts
type ShadingFunctionType2 = {
  functionType: "2";
  domain: string[];
  range?: string[];
  c0?: string[];
  c1?: string[];
  n: string;
};
```

### ShadingFunctionType3

A PDF stitching function (`FunctionType` 3).

#### Properties

- `ShadingFunctionType3`

  - `functionType`: "3"

  - `domain`: (string)[]  
    `Domain`: the lower and upper limit of each input value.

  - `range`: (string)[]  
    `Range`: the lower and upper limit of each output value.

  - `functions`: (ShadingFunction)[]  
    `Functions`: the one-input functions to stitch.

  - `bounds`: (string)[]  
    `Bounds`: the input values that separate the functions.

  - `encode`: (string)[]  
    `Encode`: the input range each function receives, two numbers per function.

#### Type definition

```ts
type ShadingFunctionType3 = {
  functionType: "3";
  domain: string[];
  range?: string[];
  functions: ShadingFunction[];
  bounds: string[];
  encode: string[];
};
```

### ShadingFunctionType4

A PDF PostScript calculator function (`FunctionType` 4).

#### Properties

- `ShadingFunctionType4`

  - `functionType`: "4"

  - `domain`: (string)[]  
    `Domain`: the lower and upper limit of each input value.

  - `range`: (string)[]  
    `Range`: the lower and upper limit of each output value.

  - `stream`: string  
    The decoded stream data: the PostScript calculator code including its
    outermost braces. The `Length`, `Filter`, `DecodeParms` and `DL`
    entries of the stream dictionary are not part of the comparison.

#### Type definition

```ts
type ShadingFunctionType4 = {
  functionType: "4";
  domain: string[];
  range: string[];
  stream: string;
};
```

### ShadingType3

A PDF radial shading (`ShadingType` 3).

#### Properties

- `ShadingType3`

  - `shadingType`: "3"

  - `colorSpace`: "DeviceGray" | "DeviceRGB" | "DeviceCMYK"  
    `ColorSpace`: the name of a device color space.

  - `background`: (string)[]  
    `Background`: the color components of the background color.

  - `bbox`: (string)[]  
    `BBox`: the left, bottom, right and top of the bounding box.

  - `antiAlias`: boolean  
    `AntiAlias`.

  - `coords`: (string)[]  
    `Coords`: the center and radius of the starting and ending circles.

  - `domain`: (string)[]  
    `Domain`: the limiting values of the parametric variable.

  - `function`: [ShadingFunction](#shadingfunction) | ([ShadingFunction](#shadingfunction))[]  
    `Function`: one function that outputs every color component, or an
    array of functions that output one color component each.

  - `extend`: (boolean)[]  
    `Extend`: whether to extend the shading beyond its start and its end.

#### Type definition

```ts
type ShadingType3 = {
  shadingType: "3";
  colorSpace:
    | "DeviceGray"
    | "DeviceRGB"
    | "DeviceCMYK";
  background?: string[];
  bbox?: string[];
  antiAlias?: boolean;
  coords: string[];
  domain?: string[];
  function:
    | ShadingFunction
    | ShadingFunction[];
  extend?: boolean[];
};
```

### ShadingSoftMask

The luminosity soft mask through which the shading of a gradient with
opacity is painted. Its transparency group paints a second shading, whose
luminosity gives the opacity.

#### Properties

- `ShadingSoftMask`

  - `s`: "Luminosity"  
    `S`: the subtype of the soft mask.

  - `group`: {colorSpace: "DeviceGray" | "DeviceRGB" | "DeviceCMYK"; isolated?: boolean; knockout?: boolean; shading: [ShadingType1](#shadingtype1) | [ShadingType2](#shadingtype2) | [ShadingType3](#shadingtype3)}

#### Type definition

```ts
type ShadingSoftMask = {
  s: "Luminosity";
  group: {
    colorSpace:
      | "DeviceGray"
      | "DeviceRGB"
      | "DeviceCMYK";
    isolated?: boolean;
    knockout?: boolean;
    shading:
      | ShadingType1
      | ShadingType2
      | ShadingType3;
  };
};
```

### CopyAssetConfig

#### Properties

- `CopyAssetConfig`

  - `includes`: (string)[]  
    Directories and files to include as asset files. Supports wildcard characters for glob patterns.

  - `excludes`: (string)[]  
    Directories and files to exclude from asset files. Supports wildcard characters for glob patterns.

  - `includeFileExtensions`: (string)[]  
    File extensions to include as asset files. (default: `[css, css.map, png, jpg, jpeg, svg, gif, webp, apng, ttf, otf, woff, woff2]`)

  - `excludeFileExtensions`: (string)[]  
    File extensions to exclude from asset files.

#### Type definition

```ts
type CopyAssetConfig = {
  includes?: string[];
  excludes?: string[];
  includeFileExtensions?: string[];
  excludeFileExtensions?: string[];
};
```

### TocConfig

#### Properties

- `TocConfig`

  - `title`: string  
    Title used for the generated ToC heading and publication manifest entry.

  - `compose`: ({ h }: { h: typeof import("hastscript").h }) => ({ heading, content }: { heading: import("hast").Element & { tagName: "h2"; children: [import("hast").Text] }; content: import("hast").Element }) => import("hast").ElementContent[]  
    Function to compose the contents of the ToC navigation element.

  - `htmlPath`: string  
    Location where the generated ToC document will be saved. (default: `index.html`)

  - `sectionDepth`: number  
    Depth of sections to include in the ToC document. (default: `0`)

  - `transformDocumentList`: (nodeList: [StructuredDocument](#structureddocument)[]) => (propsList: { children: any }[]) => any  
    Function to transform the document list.

  - `transformSectionList`: (nodeList: [StructuredDocumentSection](#structureddocumentsection)[]) => (propsList: { children: any }[]) => any  
    Function to transform the section list.

#### Type definition

```ts
type TocConfig = {
  title?: string;
  compose?: ({
    h,
  }: {
    h: typeof import("hastscript").h;
  }) => ({
    heading,
    content,
  }: {
    heading: import("hast").Element & {
      tagName: "h2";
      children: [import("hast").Text];
    };
    content: import("hast").Element;
  }) => import("hast").ElementContent[];
  htmlPath?: string;
  sectionDepth?: number;
  transformDocumentList?: (
    nodeList: StructuredDocument[],
  ) => (
    propsList: { children: any }[],
  ) => any;
  transformSectionList?: (
    nodeList: StructuredDocumentSection[],
  ) => (
    propsList: { children: any }[],
  ) => any;
};
```

### StructuredDocument

#### Properties

- `StructuredDocument`

  - `title`: string

  - `href`: string

  - `children`: ([StructuredDocument](#structureddocument))[]

  - `sections`: ([StructuredDocumentSection](#structureddocumentsection))[]

#### Type definition

```ts
type StructuredDocument = {
  title: string;
  href: string;
  children: StructuredDocument[];
  sections?: StructuredDocumentSection[];
};
```

### StructuredDocumentSection

#### Properties

- `StructuredDocumentSection`

  - `headingHtml`: string

  - `headingText`: string

  - `level`: number

  - `children`: ([StructuredDocumentSection](#structureddocumentsection))[]

  - `href`: string

  - `id`: string

#### Type definition

```ts
type StructuredDocumentSection = {
  headingHtml: string;
  headingText: string;
  level: number;
  children: StructuredDocumentSection[];
  href?: string;
  id?: string;
};
```

### CoverConfig

#### Properties

- `CoverConfig`

  - `src`: string  
    Path to the cover image for the cover page.

  - `name`: string  
    Alternative text for the cover image.

  - `htmlPath`: string | boolean  
    Path where the generated cover document will be saved. (default: `cover.html`)
    If set to a falsy value, the cover document will not be generated.

#### Type definition

```ts
type CoverConfig = {
  src: string;
  name?: string;
  htmlPath?: string | boolean;
};
```

### VfmConfig

#### Properties

- `VfmConfig`

  - `style`: string | (string)[]  
    Custom stylesheet path/URL.

  - `title`: string  
    Document title (ignored in partial mode).

  - `language`: string  
    Document language (ignored in partial mode).

  - `editPlugins`: (plugins: BuiltinPlugins) => EditedPlugins  
    Edit the plugin lists assembled by VFM before they are used. Only head-prepend and tail-append to the built-in lists are behaviorally stable across minor releases.

  - `hardLineBreaks`: boolean  
    Add `<br>` at the position of hard line breaks, without needing spaces.

  - `math`: boolean  
    Enable math syntax.

  - `mathRenderer`: "mathjax" | "mathml"  
    Renderer used when `math` is enabled. `'mathjax'` (default): keep the LaTeX source and load MathJax for runtime rendering. `'mathml'`: convert LaTeX to MathML at build time via temml, with no runtime script.

  - `partial`: boolean  
    Output markdown fragments.

  - `disableFormatHtml`: boolean  
    Disable automatic HTML format.

  - `imgFigcaptionOrder`: "img-figcaption" | "figcaption-img"  
    Order of img and figcaption elements in figure.

  - `assignIdToFigcaption`: boolean  
    Assign ID to figcaption instead of the `<code>` element.

  - `captionlessImagePolicy`: "paragraph" | "figure" | "figure-with-figcaption"  
    How to render an image-only paragraph whose `alt` is empty.

  - `parseFigcaptionAsInline`: boolean  
    Re-parse figcaption text as inline markdown (math, ruby, emphasis, footnotes, etc.).

  - `footnote`: "pandoc" | "dpub" | "gcpm" | {mode: "pandoc"} | {mode: "dpub"; call?: import("hast").Properties | DpubCallFactory; body?: import("hast").Properties | DpubBodyFactory} | {mode: "gcpm"; body?: import("hast").Properties | GcpmBodyFactory; duplicatedCall?: import("hast").Properties | GcpmDuplicatedCallFactory}

  - `rewriteRelativeHrefExtensions`: boolean | (string)[]  
    Rewrite the trailing extension of relative hyperlink hrefs to *.html. `true` is shorthand for `["md"]`; pass an array (e.g. `["md", "adoc"]`) to broaden the set of source extensions whose links get rewritten. Only `<a>` and `<area>` elements are touched (the elements that unconditionally create hyperlinks per HTML Standard §4.6); `<base>` and `<link>` are left alone because their `href` is not an author-specified navigation target. Only relative references (no scheme, no host, and the path does not start with `/`) are touched; remote URLs and rooted paths are left untouched. The rewrite is purely syntactic. The file system is not consulted, so producing the target `*.html` is the embedder's responsibility.

  - `table`: {cell?: "align-attribute" | "align-class" | "align-style" | TableCellHook}

  - `replace`: ({test: RegExp; match: (result: RegExpMatchArray, h: typeof import("hastscript").h) => import("unist").Node | string})[]

#### Type definition

```ts
type VfmConfig = {
  style?: string | string[];
  title?: string;
  language?: string;
  editPlugins?: (
    plugins: BuiltinPlugins,
  ) => EditedPlugins;
  hardLineBreaks?: boolean;
  math?: boolean;
  mathRenderer?: "mathjax" | "mathml";
  partial?: boolean;
  disableFormatHtml?: boolean;
  imgFigcaptionOrder?:
    | "img-figcaption"
    | "figcaption-img";
  assignIdToFigcaption?: boolean;
  captionlessImagePolicy?:
    | "paragraph"
    | "figure"
    | "figure-with-figcaption";
  parseFigcaptionAsInline?: boolean;
  footnote?:
    | "pandoc"
    | "dpub"
    | "gcpm"
    | { mode: "pandoc" }
    | {
        mode: "dpub";
        call?:
          | import("hast").Properties
          | DpubCallFactory;
        body?:
          | import("hast").Properties
          | DpubBodyFactory;
      }
    | {
        mode: "gcpm";
        body?:
          | import("hast").Properties
          | GcpmBodyFactory;
        duplicatedCall?:
          | import("hast").Properties
          | GcpmDuplicatedCallFactory;
      };
  rewriteRelativeHrefExtensions?:
    | boolean
    | string[];
  table?: {
    cell?:
      | "align-attribute"
      | "align-class"
      | "align-style"
      | TableCellHook;
  };
  replace?: {
    test: RegExp;
    match: (
      result: RegExpMatchArray,
      h: typeof import("hastscript").h,
    ) => import("unist").Node | string;
  }[];
};
```

### CssConfig

#### Properties

- `CssConfig`

  - `postcss`: string | import("postcss").ProcessOptions & { plugins?: import("postcss").AcceptedPlugin[] }  
    Inline PostCSS config, or a directory to search for the PostCSS config file from.
    (default: the directory of the Vivliostyle config file)
    If an inline config is provided, the PostCSS config file is not searched.

#### Type definition

```ts
type CssConfig = {
  postcss?:
    | string
    | (import("postcss").ProcessOptions & {
        plugins?: import("postcss").AcceptedPlugin[];
      });
};
```

### ServerConfig

#### Properties

- `ServerConfig`

  - `host`: boolean | string  
    IP address the server should listen on.
    Set to `true` to listen on all addresses.
    (default: `true` if a PDF build with Docker render mode is required, otherwise `false`)

  - `port`: number  
    Port the server should listen on. (default: `13000`)

  - `proxy`: {[key: (string)]: import("vite").ProxyOptions | string}  
    Custom proxy rules for the Vivliostyle preview server.

  - `allowedHosts`: (string)[] | boolean  
    The hostnames that are allowed to respond to.
    Set to `true` to allow all hostnames.
    See [`server.allowedHosts` option of Vite](https://vite.dev/config/server-options.html#server-allowedhosts) for more details.

#### Type definition

```ts
type ServerConfig = {
  host?: boolean | string;
  port?: number;
  proxy?: {
    [key: string]:
      | import("vite").ProxyOptions
      | string;
  };
  allowedHosts?: string[] | boolean;
};
```
<!-- END config API -->
