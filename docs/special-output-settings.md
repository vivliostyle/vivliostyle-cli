# Special Output Settings

## Output in EPUB Format

To output in EPUB format, use the `-f` (`--format`) option with the `vivliostyle build` command, specifying `epub`, or use the `.epub` extension with the `-o` (`--output`) option.

When outputting in EPUB format, it is recommended to set the table of contents. Refer to [Creating Table of Contents Page](./toc-page.md) and configure `toc` in the configuration file. Then, set EPUB in the output options as follows:

```
vivliostyle build -o output.epub
```

You can also generate both PDF and EPUB in a single `vivliostyle build` command as follows (this applies to other output formats as well):

```
vivliostyle build -o pdfbook.pdf -o epubbook.epub
```

Vivliostyle CLI generates EPUB files compliant with EPUB 3. However, the CSS files applied to EPUB are output as they are, which may cause display issues depending on the EPUB viewer. To support more EPUB viewers, apply themes or CSS files compatible with each viewer. For Japanese EPUBs, we provide the Vivliostyle Theme ["@vivliostyle/theme-epub3j"](https://github.com/vivliostyle/themes/tree/main/packages/%40vivliostyle/theme-epub3j) compliant with the [EBPAJ EPUB 3 File Creation Guide](https://dpfj.or.jp/counsel/guide).

## Output in Web Publication (WebPub) Format

To generate a Web Publication (WebPub), specify `webpub` with the `-f` (`--format`) option in the `vivliostyle build` command. Specify the directory to place the WebPub with the `-o` (`--output`) option.

```
vivliostyle build -o webpub/ -f webpub
```

The generated WebPub directory contains a publication manifest `publication.json` file, which describes information such as the loading order of the HTML files of the content. This complies with the W3C standard specification [Publication Manifest](https://www.w3.org/TR/pub-manifest/).

WebPub can be used to create publications that can be read on the web. You can also generate a PDF from WebPub by specifying the `publication.json` file to the `vivliostyle build` command as follows:

```
vivliostyle build webpub/publication.json -o pdfbook.pdf
```

## Generating Print-Ready PDF

In the PDF that Vivliostyle CLI normally outputs, colors are recorded in RGB (combinations of red, green, and blue light), which is meant for screens. Commercial printing, on the other hand, generally expresses colors in CMYK (cyan, magenta, yellow, and black inks). A PDF submitted to a print provider may therefore have to meet different requirements from a PDF for reading on screen.

The settings you need depend on the PDF format that the print provider accepts. Check its submission guidelines first.

If it accepts RGB PDF files, no additional settings are required. You can submit the regular PDF as is, and the print provider converts it to CMYK.

If it requires a CMYK PDF, follow [CMYK](#cmyk) to make the colors and images CMYK. If it requires PDF/X, make the colors, images, and other content meet the requirements of PDF/X, and then set up [Labeling the PDF as PDF/X](#labeling-the-pdf-as-pdfx).

PDF/X is an international standard that defines the requirements for PDF files used in printing. It has several variants, such as PDF/X-1a and PDF/X-4, which differ in the colors and effects they allow.

Enabling either feature does not by itself make the PDF suitable for submission. For CMYK, you need to specify the CMYK values of the colors you use and how to convert images. Labeling the PDF as PDF/X only writes the information that identifies the file as PDF/X, and does not convert the content. Before submission, check the PDF in the way your print provider specifies.

### If You Used the `preflight` Option

v11 and earlier had the `preflight`, `preflightOption`, and `pressReady` options (`--preflight`, `--preflight-option`, `--press-ready`), which converted the output PDF to PDF/X-1a with an external tool, [press-ready](https://github.com/vibranthq/press-ready). They were removed in v12, so remove them from your configuration file and commands.

If you need CMYK or PDF/X, migrate to the features above. Unlike the removed options, they do not convert the whole PDF automatically, so you need to review the settings for colors and images. See [#949](https://github.com/vivliostyle/vivliostyle-cli/issues/949) for the background.

## Running in a Container

Building with the container image `ghcr.io/vivliostyle/cli` fixes the output environment, so that the result does not depend on the OS or the fonts of the host. See [Using the Container Image](./using-container.md) for how to use it and how to migrate from the removed `renderMode` and `image` options.

## Reuse a running Chromium for local PDF builds

Launch Chrome or Chromium with a dedicated profile and a loopback DevTools
address. Choose an unused profile directory for this purpose.

```sh
google-chrome --headless --user-data-dir="$HOME/.vivliostyle-chrome" \
  --remote-debugging-address=127.0.0.1 --remote-debugging-port=9222 about:blank
```

In a second terminal, build two manuscripts through the same connection.

```sh
vivliostyle build --browser-url http://127.0.0.1:9222 input.md -o output.pdf
vivliostyle build --browser-url http://127.0.0.1:9222 chapter.md -o chapter.pdf
```

Each PDF build uses its own browser context. Chrome remains running until you
stop it. Set browser launch options, such as proxy settings, when starting
Chrome. The option is for local Chromium PDF rendering.

For HTTP inputs, a browser that enforces CORS needs the source server to allow
requests from the Vivliostyle Viewer's origin.

**Other processes on the same machine can also control the browser through the
DevTools connection.** Use the dedicated profile and keep the interface bound to
loopback.

## Generating PDF Bookmarks

The PDF output by the `vivliostyle build` command generates bookmarks based on the table of contents. PDF bookmarks can be used for table of contents navigation in PDF viewing software such as Adobe Acrobat.

This bookmark generation feature is enabled when the publication includes a table of contents. When [generating PDF from EPUB](./getting-started.md#generate-pdfs-from-other-formats), the table of contents included in the EPUB is used. For other cases, refer to [Creating a Table of Contents](./toc-page.md).

## CMYK

- [Example: cmyk](https://github.com/vivliostyle/vivliostyle-cli/tree/main/examples/cmyk)

To output CMYK colors in a PDF, set `pdfPostprocess.cmyk` to `true` or a configuration object in `vivliostyle.config.js`.

```js
import { defineConfig } from '@vivliostyle/cli';

export default defineConfig({
  entry: ['manuscript.html'],
  pdfPostprocess: {
    cmyk: true,
  },
});
```

This feature applies the CMYK values specified in the manuscript and separately prepared images to the PDF in post-processing. It requires control over the intended colors and an understanding of how PDF drawing elements are represented; enabling it does not automatically produce colors suited to a printing condition.

### How color replacement works

Vivliostyle.js and Vivliostyle Viewer lay out pages in a web browser, and Vivliostyle CLI saves those pages using the browser's PDF output. The CMYK feature temporarily represents CMYK values as RGB colors that the browser can display, then replaces them with the original CMYK values after PDF generation. This depends on Chromium/Chrome and its rendering engine, Skia, preserving `color(srgb ...)` values in the PDF. In the following sections, “browser” refers to Chromium/Chrome.

The available processing depends on how an element is represented in the PDF.

| PDF representation | Examples in the manuscript | Supported processing |
| --- | --- | --- |
| Vector graphics | Text, borders, background colors, SVG vector elements, outline glyphs of color fonts | Color replacement with `cmyk` |
| Shadings | CSS and SVG gradients | Color replacement with `cmyk` (under certain conditions) |
| Raster graphics | Raster images placed with `img`, elements rasterized by the browser, bitmap glyphs of color fonts | Image replacement with `replaceImage` |

The browser may rasterize an element when effects such as filters are applied. Specifying an element's color in CSS does not guarantee that it will be eligible for color replacement.

Color replacement operates on RGB values in the PDF and cannot distinguish an RGB specification from a CMYK specification in the manuscript. For example, if `rgb(0 0 0)` and `device-cmyk(0 0 0 1)` are used together, RGB black processed by color replacement also becomes K100. This feature is not designed to freely mix RGB and CMYK colors.

### Specifying CMYK colors in CSS

Use [`device-cmyk()`](https://drafts.csswg.org/css-color-5/#device-cmyk) to specify CMYK values in CSS. Each component accepts a number from 0 to 1 or a percentage from 0% to 100%.

```css
body {
  color: device-cmyk(0 0 0 1);
}

h1 {
  color: device-cmyk(100% 0% 0% 0%);
}
```

Vivliostyle collects `device-cmyk()` values from CSS and builds a mapping between their browser-facing RGB values and CMYK values. When `pdfPostprocess.cmyk` is enabled, this map is used to replace colors after PDF generation. Preview displays the RGB representation before replacement.

### Reserving RGB colors for SVG and other content

SVG vector elements are eligible for color replacement, but Vivliostyle does not collect `device-cmyk()` values from CSS or attributes inside SVG. Register the RGB colors used in the SVG and their intended CMYK values in `pdfPostprocess.cmyk.reserveMap`.

```js
import { defineConfig } from '@vivliostyle/cli';

export default defineConfig({
  entry: ['manuscript.html'],
  pdfPostprocess: {
    cmyk: {
      reserveMap: [
        ['#80ffff', { c: 5000, m: 0, y: 0, k: 0 }],
        ['#808080', { c: 0, m: 0, y: 0, k: 5000 }],
        ['#408080', { c: 5000, m: 0, y: 0, k: 5000 }],
      ],
    },
  },
});
```

This example replaces `#80ffff` with C50, `#808080` with K50, and `#408080` with C50+K50 in the SVG. RGB values accept hexadecimal notation such as `#80ffff` or an object such as `{ r: 5000, g: 10000, b: 10000 }`. RGB and CMYK object components are integers from 0 to 10000, where 5000 represents 50%. During color replacement, PDF RGB values are rounded to this scale for matching.

Multiple RGB values can be assigned to the same CMYK value.

### Converting unmapped RGB colors

`pdfPostprocess.cmyk.fallback` converts RGB colors that are not covered by the `device-cmyk()` and `reserveMap` mappings. A fallback function receives `{ r, g, b }` and returns `{ c, m, y, k }`, with each component an integer from 0 to 10000. Return `null` to leave a color unmapped. Asynchronous functions are supported.

```js
import { defineConfig } from '@vivliostyle/cli';

export default defineConfig({
  entry: ['manuscript.html'],
  pdfPostprocess: {
    cmyk: {
      fallback: ({ r, g, b }) => {
        if (r === 1686 && g === 1686 && b === 1686) {
          return { c: 0, m: 0, y: 0, k: 8300 };
        }
        return null;
      },
      ifUnmappedColorsFound: 'error',
    },
  },
});
```

This example converts the PDF RGB color with all components equal to 1686 (corresponding to `#2b2b2b`) to K83 and fails if any other unmapped RGB color is found.

For content such as SVGs whose colors cannot all be controlled, the following conversion functions are available from `@vivliostyle/cli`. When the intended CMYK values are known, specify them with `device-cmyk()`, `reserveMap`, or `fallback`. Automatic conversion may not produce the intended ink distribution.

| Function | Conversion |
| --- | --- |
| `createBuiltinCmykConversion()` | Converts to CMYK using MuPDF's built-in conversion |
| `createBuiltinGrayConversion()` | Converts to grayscale and maps the result to the K component |
| `createIccConversion({ outputProfile })` | Converts using a supplied ICC profile. Accepts CMYK or Gray profiles; Gray results are mapped to the K component |

For example, import `createBuiltinCmykConversion` and specify `fallback: createBuiltinCmykConversion()`. For an ICC profile example, see “ICC profiles and output intents” below.

### When CMYK color replacement applies to gradients

A CSS gradient is output to the PDF as a shading, a drawing structure that defines a color transition using coordinates and functions. Vivliostyle converts a gradient to CMYK when its CSS produces a specific structure that expresses the transition as pairs of start and end colors and when all of its color stops are specified with `device-cmyk()` or covered by `reserveMap` or `fallback`. Typically, `linear-gradient()` and `radial-gradient()` functions that use only opaque colors produce such shadings. The following gradients take other forms and are not eligible for color replacement:

- Repeating gradients such as `repeating-linear-gradient()`
- `conic-gradient()`
- Gradients that contain a semi-transparent color or `transparent`

For a gradient with a color hint (an interpolation midpoint), the browser writes intermediate colors that it calculates into the shading. Vivliostyle does not record these colors in the color map, so you need to cover them with `reserveMap` or `fallback`. In the following example, the `30%` color hint results in intermediate colors that are not specified in the CSS.

```css
.box {
  background-image: linear-gradient(
    to right,
    device-cmyk(0 0 0 0),
    30%,
    device-cmyk(1 0 0 0)
  );
}
```

<details>
<summary>Example of the output structure</summary>

```
<<
  /ShadingType 2
  /ColorSpace /DeviceRGB
  /Function <<
    /FunctionType 3
    /Functions [
      << /FunctionType 2 /C0 [1 1 1] /C1 [.7344 1 1] ... >>
      << /FunctionType 2 /C0 [.7344 1 1] /C1 [.6041 1 1] ... >>
      << /FunctionType 2 /C0 [.6041 1 1] /C1 [.5 1 1] ... >>
      ...
      << /FunctionType 2 /C0 [.2384 1 1] /C1 [0 1 1] ... >>
    ]
    ...
  >>
  ...
>>
```

</details>

For gradients in CMYK, it is often easier to prepare a raster image from the start than to specify colors as described above with the internal structure of the PDF in mind. Raster images can also be used for gradients in forms that are not eligible for color replacement.

### Replacing images

`pdfPostprocess.replaceImage` substitutes images in the PDF. It can also replace images with non-CMYK images, so it is configured outside `cmyk` and works even when `cmyk` is disabled.

Place a browser-displayable RGB image in the manuscript, specify that RGB image as `source`, and specify the CMYK image as `replacement`.

If a CMYK JPEG is placed in the manuscript, the browser can display it, but embeds an RGB conversion in the PDF. Placing it directly in the manuscript does not preserve its CMYK values. Image matching also fails between the original CMYK JPEG and the RGB image in the PDF, so specifying the CMYK JPEG as `source` does not produce a match. To use a CMYK JPEG, prepare a separate RGB version for display and matching, and specify the CMYK JPEG itself as `replacement`.

```js
import {
  createBuiltinGrayConversionReplacement,
  defineConfig,
} from '@vivliostyle/cli';

export default defineConfig({
  entry: ['manuscript.html'],
  pdfPostprocess: {
    cmyk: true,
    replaceImage: [
      { source: /^(.*)_rgb\.png$/, replacement: '$1_cmyk.tiff' },
      createBuiltinGrayConversionReplacement(),
    ],
  },
});
```

`source` accepts a local image path or a regular expression. Regular expressions match file paths relative to `entryContext`, and a string `replacement` can refer to captured groups with `$1`, etc. Relative image paths are resolved from `entryContext`.

This example first replaces images such as `ck_rgb.png` with their corresponding `ck_cmyk.tiff` files, then converts the remaining images to grayscale. Candidates are tried in array order, and later candidates are not applied once a replacement succeeds. File-based replacement compares image dimensions and pixels rather than filenames in the PDF. If the browser embeds an image after applying a filter or cropping it with `object-view-box`, the image may no longer match its source file.

In addition to a path, `replacement` accepts a replacement function. For automatic conversion, use the following functions. Function-based replacements can also be placed directly in the array without a `source`, as in the example above. This allows conversion of images loaded from URLs without a local source file, or images rasterized by the browser.

| Function | Destination |
| --- | --- |
| `createBuiltinCmykConversionReplacement()` | DeviceCMYK |
| `createBuiltinGrayConversionReplacement()` | DeviceGray |
| `createBuiltinRgbConversionReplacement()` | DeviceRGB |
| `createIccConversionReplacement({ outputProfile })` | DeviceCMYK, DeviceGray, or DeviceRGB, matching the ICC profile |

A replacement function receives `{ image, mupdf }` and returns an image created with the supplied `mupdf` module, or `null` to try the next candidate. Asynchronous functions are supported. For image ownership and disposal requirements, see [ReplaceFunction](./api-javascript.md#replacefunction) and [ReplaceFunctionContext](./api-javascript.md#replacefunctioncontext).

### Detecting unconverted colors and images

`pdfPostprocess.cmyk` provides separate policies for unconverted colors and images.

| Setting | Detection target |
| --- | --- |
| `ifUnmappedColorsFound` | RGB color specifications not converted by the color map or `fallback` |
| `ifIncompatibleImagesFound` | Images encountered during the image scan whose color space is neither DeviceCMYK nor DeviceGray |

Both accept `"warn"` (log a warning, the default), `"error"` (fail the build), or `"ignore"` (do not report). Image validation also checks replacement images and runs even when `replaceImage` is not configured. Disabling `cmyk` disables this image validation.

For shadings, only those in the form eligible for replacement are checked. Shadings in other forms are not reported even if they remain in RGB.

These policies check the elements visited by the conversion process. They do not guarantee the color spaces of all drawing elements on the page or suitability for a printing condition. Check the output PDF separately. For example, Ghostscript's [`ink_cov` device](https://ghostscript.readthedocs.io/en/latest/Devices.html#ink-coverage-output) reports CMYK ink amounts per page. For one- or two-color printing, these values can reveal use of unintended ink channels. For four-color CMYK printing, they cannot determine whether RGB elements remain.

```sh
gs -dQUIET -dBATCH -dNOPAUSE -sOutputFile=- -sDEVICE=ink_cov output.pdf
```

### ICC profiles and output intents

The ICC profile given as `pdfPostprocess.pdfx.outputIntent` is embedded as the output intent when [labeling the PDF as PDF/X](#labeling-the-pdf-as-pdfx). It does not validate that the profile is appropriate for the PDF content.

When using automatic conversion for the output condition specified by the output intent, specify the same profile in the conversion functions’ `outputProfile`. The conversion produces device colors for that output condition.

```js
import {
  createIccConversion,
  createIccConversionReplacement,
  defineConfig,
} from '@vivliostyle/cli';

export default defineConfig({
  entry: ['manuscript.html'],
  pdfPostprocess: {
    cmyk: {
      fallback: createIccConversion({ outputProfile: './print-cmyk.icc' }),
    },
    replaceImage: [
      createIccConversionReplacement({ outputProfile: './print-cmyk.icc' }),
    ],
    pdfx: { version: 'X-4', outputIntent: './print-cmyk.icc' },
  },
});
```

CMYK values specified with `device-cmyk()` or `reserveMap` are output as DeviceCMYK, so they do not need ICC conversion. `createIccConversion` converts the RGB values passed to `fallback` to DeviceCMYK values using `outputProfile`. `createIccConversionReplacement` converts images and outputs them in the Device color space corresponding to the profile. The destination ICC profile itself is not embedded in the image.

All automatic conversion functions also accept `inputProfile`. This ICC profile is used to interpret unprofiled DeviceRGB, DeviceGray, or DeviceCMYK input and must match the input's color space. Input to `cmyk.fallback` is always RGB. If an image already has an ICC profile, that profile is used.

Without the color replacement that Vivliostyle implements, CSS colors are resolved to sRGB and written to the PDF as DeviceRGB. `pdfPostprocess.defaultRgbProfile` specifies the profile that indicates how DeviceRGB is interpreted. This is usually an sRGB profile.

Relative paths in `inputProfile`, `outputProfile`, `defaultRgbProfile`, and `pdfx.outputIntent` are resolved from `entryContext`.

## Labeling the PDF as PDF/X

`pdfPostprocess.pdfx` writes the identification metadata of a PDF/X conformance level and the output intent into the output PDF. `version` is `"X-4"` for PDF/X-4 or `"X-1a:2003"` for PDF/X-1a:2003, and `outputIntent` is the path to the ICC profile embedded as the output intent. It does not convert the content into content that satisfies the level. Only a document whose links are disabled and whose colors, transparency effects, and so on are set appropriately becomes PDF/X-conformant with this option. Check conformance with the preflight that the print provider specifies.

```js
import { defineConfig } from '@vivliostyle/cli';

export default defineConfig({
  entry: ['manuscript.html'],
  pdfPostprocess: {
    cmyk: true,
    pdfx: { version: 'X-4', outputIntent: './print-cmyk.icc' },
  },
});
```

The label consists of the following.

- X-4: XMP metadata with the PDF/X identification `pdfxid:GTS_PDFXVersion`, `pdf:Trapped`, `xmpMM:DocumentID`, `xmpMM:VersionID`, `xmpMM:RenditionClass`, and the document information mirrored as `dc:title`, `dc:creator`, `dc:description`, `pdf:Keywords`, `xmp:CreatorTool`, `pdf:Producer`, `xmp:CreateDate`, `xmp:ModifyDate`, and `xmp:MetadataDate`.
- X-1a:2003: `GTS_PDFXVersion` and `Trapped` in the document information.
- Both levels: a `GTS_PDFX` output intent (`OutputIntents`) whose `DestOutputProfile` is the `outputIntent` profile, and a file identifier (`ID`) in the trailer.
