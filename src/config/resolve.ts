import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  type Metadata,
  readMetadata,
  type StringifyMarkdownOptions,
  VFM,
} from '@vivliostyle/vfm';
import { lookup as mime } from 'mime-types';
import npa from 'npm-package-arg';
import { globSync } from 'tinyglobby';
import type { Processor } from 'unified';
import upath from 'upath';
import * as v from 'valibot';
import type { ResolvedConfig as ResolvedViteConfig, UserConfig } from 'vite';

import {
  CONTAINER_LOCAL_HOSTNAME,
  CONTAINER_URL,
  COVER_HTML_FILENAME,
  COVER_HTML_IMAGE_ALT,
  DEFAULT_BROWSER_VERSIONS,
  EPUB_OUTPUT_VERSION,
  MANIFEST_FILENAME,
  TOC_FILENAME,
  TOC_TITLE,
} from '../constants.js';
import type { CMYKValue } from '../global-viewer.js';
import { Logger } from '../logger.js';
import { resolveLocalStyleFile } from '../processor/css.js';
import { readMarkdownMetadata } from '../processor/markdown.js';
import { resolveProxyBypass } from '../proxy.js';
import {
  cliVersion,
  cwd as defaultCwd,
  detectBrowserPlatform,
  getEpubRootDir,
  isInContainer,
  isValidUri,
  pathContains,
  pathEquals,
  readPackageJson,
  statFileSync,
  touchTmpFile,
} from '../util.js';
import type {
  ArticleEntryConfig,
  BrowserType,
  CmykConversion,
  CmykConvertFunction,
  ContentsEntryConfig,
  CoverEntryConfig,
  EntryConfig,
  HastTransformFunction,
  ImageConversionReplacement,
  InlineOptions,
  InputFormat,
  ParsedBuildTask,
  PdfPostprocessConfig,
  PostcssInlineConfig,
  ReplaceFunction,
  ResolvedImageConversionReplacement,
  ResolvedReplaceImageConfig,
  ResolvedReplaceImageEntry,
  ResolvedReplaceFunction,
  ResolvedReplacement,
  ShadingReplacementPair,
  StructuredDocument,
  StructuredDocumentSection,
  ThemeConfig,
  TocCompose,
} from './schema.js';
import { ImageConversionReplacementSchema } from './schema.js';

export type ParsedTheme = UriTheme | FileTheme | PackageTheme;

export interface UriTheme {
  type: 'uri';
  name: string;
  location: string;
}

export interface FileTheme {
  type: 'file';
  name: string;
  source: string;
  location: string;
}

export interface PackageTheme {
  type: 'package';
  name: string;
  specifier: string;
  location: string;
  registry: boolean;
  importPath?: string | string[];
}

export type EntrySource = FileEntrySource | UriEntrySource;

export interface DocumentProcessor {
  processorFactory: DocumentProcessorFactory;
  metadataReader: DocumentMetadataReader;
}

export interface FileEntrySource {
  type: 'file';
  pathname: string;
  contentType: ManuscriptMediaType;
  documentProcessor?: DocumentProcessor;
}

export interface UriEntrySource {
  type: 'uri';
  href: string;
  rootDir: string;
}

export const manuscriptMediaTypes = [
  'text/markdown',
  'text/html',
  'text/plain',
  'application/xhtml+xml',
  // a special MIME type indicates that a custom processor is used
  'text/x-vivliostyle-custom',
] as const;
export type ManuscriptMediaType = (typeof manuscriptMediaTypes)[number];

export interface ManuscriptEntry {
  contentType: ManuscriptMediaType;
  title?: string;
  themes: ParsedTheme[];
  source: EntrySource;
  template?: undefined;
  target: string;
  rel?: string | string[];
}

export interface ContentsEntry {
  rel: 'contents';
  title?: string;
  themes: ParsedTheme[];
  source?: undefined;
  template?: EntrySource;
  target: string;
  tocTitle: string;
  compose?: TocCompose;
  sectionDepth: number;
  transform: {
    transformDocumentList:
      | HastTransformFunction<StructuredDocument>
      | undefined;
    transformSectionList:
      | HastTransformFunction<StructuredDocumentSection>
      | undefined;
  };
  pageBreakBefore?: 'left' | 'right' | 'recto' | 'verso';
  pageCounterReset?: number;
}

export interface CoverEntry {
  rel: 'cover';
  title?: string;
  themes: ParsedTheme[];
  source?: undefined;
  template?: EntrySource;
  target: string;
  coverImageSrc: string;
  coverImageAlt: string;
  pageBreakBefore?: 'left' | 'right' | 'recto' | 'verso';
}

export type ParsedEntry = ManuscriptEntry | ContentsEntry | CoverEntry;

export interface WebPublicationManifestConfig {
  type: 'webpub';
  manifestPath: string;
  needToGenerateManifest: boolean;
}

export interface EpubEntryConfig {
  type: 'epub';
  epubPath: string;
  epubTmpOutputDir: string;
}

export interface EpubOpfEntryConfig {
  type: 'epub-opf';
  epubOpfPath: string;
}

export interface WebBookEntryConfig {
  type: 'webbook';
  webbookEntryUrl: string;
  webbookPath: string | undefined;
}

export type ViewerInputConfig =
  | WebPublicationManifestConfig
  | EpubEntryConfig
  | EpubOpfEntryConfig
  | WebBookEntryConfig;

export interface RGBValue {
  r: number;
  g: number;
  b: number;
}

export type CmykMapEntry = [RGBValue, CMYKValue];

function parseHexColor(hex: string): RGBValue {
  let b: number, g: number, r: number;
  if (hex.length === 4 || hex.length === 5) {
    // #RGB or #RGBA (alpha discarded)
    r = Number.parseInt(hex[1] + hex[1], 16);
    g = Number.parseInt(hex[2] + hex[2], 16);
    b = Number.parseInt(hex[3] + hex[3], 16);
  } else {
    // #RRGGBB or #RRGGBBAA (alpha discarded)
    r = Number.parseInt(hex.slice(1, 3), 16);
    g = Number.parseInt(hex.slice(3, 5), 16);
    b = Number.parseInt(hex.slice(5, 7), 16);
  }
  // NOTE:
  // Chromium (Skia) converts 8-bit color values to decimal strings
  // via the following chain:
  //   Sk4f_fromL32 (SkSwizzlePriv.h)
  //     float f = byte * (1 / 255.0f);
  //   ColorToDecimalF (SkPDFUtils.cpp)
  //     int x = floor(f * 10^4 + 0.5);
  // For every value in the 0–255 range, this produces the same result as
  // Math.round(byte_val / 255 * 10000).
  // The following script can be used to verify this:
  // ```
  // $ uv run --with playwright --with pymupdf python3 - <<'EOF'
  // import re
  // import subprocess
  // from playwright.sync_api import sync_playwright
  // import pymupdf
  // with sync_playwright() as p, p.chromium.launch() as browser, browser.new_page() as page:
  //   for i in range(256):
  //     page.set_content(f"<style>body{{background-color:rgb({i},0,0)}}</style>")
  //     with pymupdf.open("pdf", page.pdf(print_background=True)) as doc:
  //       print(
  //         f"{i}:{
  //           list(re.finditer(r'([\d.]+)\s+[\d.]+\s+[\d.]+\s+rg\b', doc.xref_stream(doc[0].get_contents()[0]).decode()))[0].group(1)
  //         }:{
  //           subprocess.run(['node', '-e', f'console.log(Math.round(({i} / 255) * 10000))'], stdout=subprocess.PIPE).stdout.decode().strip()
  //         }"
  //       )
  // EOF
  //
  // 0:0:0
  // 1:.0039:39
  // 2:.0078:78
  // 3:.0118:118
  // 4:.0157:157
  // ...
  // 252:.9882:9882
  // 253:.9922:9922
  // 254:.9961:9961
  // 255:1:10000
  // ```
  return {
    r: Math.round((r / 255) * 10000),
    g: Math.round((g / 255) * 10000),
    b: Math.round((b / 255) * 10000),
  };
}

function resolveMapEntries(
  entries: [{ r: number; g: number; b: number } | string, CMYKValue][],
): CmykMapEntry[] {
  return entries.map(([rgb, cmyk]) => {
    const resolvedRgb = typeof rgb === 'string' ? parseHexColor(rgb) : rgb;
    return [resolvedRgb, cmyk];
  });
}

export interface PdfxConfig {
  version: 'X-4' | 'X-1a:2003';
  outputIntent: string;
}

function resolvePdfxConfig(
  pdfx: PdfPostprocessConfig['pdfx'],
  entryContextDir: string,
): PdfxConfig | undefined {
  return pdfx === undefined
    ? undefined
    : {
        version: pdfx.version,
        outputIntent: upath.resolve(entryContextDir, pdfx.outputIntent),
      };
}

export interface CmykConfig {
  ifUnmappedColorsFound: 'warn' | 'error' | 'ignore';
  ifIncompatibleImagesFound: 'warn' | 'error' | 'ignore';
  experimentalIfIncompatibleShadingsFound: 'warn' | 'error' | 'ignore';
  overrideMap: CmykMapEntry[];
  reserveMap: CmykMapEntry[];
  fallback: CmykConvertFunction | CmykConversion | undefined;
  mapOutput: string | undefined;
}

export interface PdfOutput {
  format: 'pdf';
  path: string;
  renderMode: 'local' | 'docker';
  preflight: 'press-ready' | 'press-ready-local' | undefined;
  preflightOption: string[];
  cmyk: CmykConfig | false;
  replaceImage: ResolvedReplaceImageConfig;
  defaultRgbProfile?: string;
  pdfx?: PdfxConfig;
  experimentalReplaceShading?: ShadingReplacementPair[];
  experimentalShadingListOutput?: string;
}

export interface WebPublicationOutput {
  format: 'webpub';
  path: string;
}

export interface EpubOutput {
  format: 'epub';
  path: string;
  // Reserved for future updates
  version: '3.0';
}

export type OutputConfig = PdfOutput | WebPublicationOutput | EpubOutput;

export type PageSize = { format: string } | { width: string; height: string };

export type DocumentProcessorFactory = (
  options: StringifyMarkdownOptions,
  metadata: Metadata,
) => Processor;

export type DocumentMetadataReader = (content: string) => Metadata;

export const UseTemporaryServerRoot = Symbol('UseTemporaryServerRoot');
export type UseTemporaryServerRoot = typeof UseTemporaryServerRoot;

export type ResolvedTaskConfig = {
  serverRootDir: string | UseTemporaryServerRoot;
  entryContextDir: string;
  workspaceDir: string;
  themesDir: string;
  entries: ParsedEntry[];
  input: {
    format: InputFormat;
    entry: string;
  };
  viewerInput: ViewerInputConfig;
  outputs: OutputConfig[];
  themeIndexes: Set<ParsedTheme>;
  copyAsset: {
    includes: string[];
    excludes: string[];
    fileExtensions: string[];
  };
  exportAliases: {
    source: string;
    target: string;
  }[];
  temporaryFilePrefix: string;
  size: PageSize | undefined;
  cropMarks: boolean;
  bleed: string | undefined;
  cropOffset: string | undefined;
  css: string | undefined;
  customStyle: string | undefined;
  customUserStyle: string | undefined;
  singleDoc: boolean;
  quick: boolean;
  title: string | undefined;
  author: string | undefined;
  language: string | undefined;
  readingProgression: 'ltr' | 'rtl' | undefined;
  vfmOptions: {
    hardLineBreaks: boolean;
    disableFormatHtml: boolean;
  };
  postcss: string | PostcssInlineConfig | UseTemporaryServerRoot;
  cover:
    | {
        src: string;
        name: string;
      }
    | undefined;
  timeout: number;
  sandbox: boolean;
  browser: {
    type: BrowserType;
    tag: string;
    executablePath: string | undefined;
    url?: string;
  };
  proxy:
    | {
        server: string;
        bypass: string | undefined;
        username: string | undefined;
        password: string | undefined;
      }
    | undefined;
  image: string;
  viewer: string | undefined;
  viewerParam: string | undefined;
  logLevel: 'silent' | 'info' | 'verbose' | 'debug';
  ignoreHttpsErrors: boolean;
  base: string;
  server: Required<
    Pick<
      ResolvedViteConfig['server'],
      'host' | 'port' | 'proxy' | 'allowedHosts'
    >
  >;
  static: Record<string, string[]>;
  rootUrl: string;
  viteConfig: UserConfig | undefined;
  viteConfigFile: string | boolean;
};

const DEFAULT_ASSET_EXTENSIONS = [
  'css',
  'css.map',
  'png',
  'jpg',
  'jpeg',
  'svg',
  'gif',
  'webp',
  'apng',
  'ttf',
  'otf',
  'woff',
  'woff2',
];

function isManuscriptMediaType(
  mediaType: string | false,
): mediaType is ManuscriptMediaType {
  return !!(
    mediaType && (manuscriptMediaTypes as readonly string[]).includes(mediaType)
  );
}

const htmlExtensions = ['.html', '.htm', '.xhtml', '.xht'] as const;

/**
 * Convert non-HTML file extensions to .html
 * HTML/XHTML extensions are preserved as-is
 */
function toHtmlExtension(filename: string): string {
  const ext = upath.extname(filename).toLowerCase();
  if (
    htmlExtensions.includes(
      // @ts-expect-error check membership
      ext,
    )
  ) {
    return filename;
  }
  return `${filename.slice(0, -ext.length)}.html`;
}

export function isWebPubConfig(
  config: ResolvedTaskConfig,
): config is ResolvedTaskConfig & {
  viewerInput: WebPublicationManifestConfig;
} {
  return config.viewerInput.type === 'webpub';
}

export function isWebbookConfig(
  config: ResolvedTaskConfig,
): config is ResolvedTaskConfig & {
  viewerInput: WebBookEntryConfig;
} {
  return config.viewerInput.type === 'webbook';
}

export function parsePackageName(
  specifier: string,
  cwd: string,
): npa.Result | null {
  try {
    let result = npa(specifier, cwd);
    // #373: Relative path specifiers may be assumed as shorthand of hosted git
    // (ex: foo/bar -> github:foo/bar)
    if (result.type === 'git' && result.saveSpec?.startsWith('github:')) {
      result = npa(`file:${specifier}`, cwd);
    }
    return result;
  } catch (error) {
    return null;
  }
}

// parse theme locator
export function parseTheme({
  theme,
  context,
  workspaceDir,
  themesDir,
}: {
  theme: string | ThemeConfig;
  context: string;
  workspaceDir: string;
  themesDir: string;
}): ParsedTheme {
  const { specifier, import: importPath } =
    typeof theme === 'string' ? { specifier: theme, import: undefined } : theme;

  // url
  if (isValidUri(specifier)) {
    return {
      type: 'uri',
      name: upath.basename(specifier),
      location: specifier,
    };
  }

  // bare .css file
  const stylePath = resolveLocalStyleFile(specifier, context);
  if (stylePath) {
    const sourceRelPath = upath.relative(context, stylePath);
    return {
      type: 'file',
      name: upath.basename(specifier),
      source: stylePath,
      location: upath.resolve(workspaceDir, sourceRelPath),
    };
  }

  // node_modules, local pkg
  const parsed = parsePackageName(specifier, context);

  if (!parsed) {
    throw new Error(`Invalid package name: ${specifier}`);
  }
  // To security reason, Vivliostyle CLI disallow other than npm registry or local file as download source
  // TODO: Add option that user can allow an unofficial registry explicitly
  if (!parsed.registry && parsed.type !== 'directory') {
    throw new Error(`This package specifier is not allowed: ${specifier}`);
  }
  let name = parsed.name;
  let resolvedSpecifier = specifier;
  if (parsed.type === 'directory' && parsed.fetchSpec) {
    const pkgJsonPath = upath.join(parsed.fetchSpec, 'package.json');
    if (fs.existsSync(pkgJsonPath)) {
      name = readPackageJson(pkgJsonPath).name ?? null;
      resolvedSpecifier = parsed.fetchSpec;
    }
  }
  if (!name) {
    throw new Error(`Could not determine the package name: ${specifier}`);
  }
  return {
    type: 'package',
    name,
    specifier: resolvedSpecifier,
    location: upath.join(themesDir, 'node_modules', name),
    // oxlint-disable-next-line typescript/no-unnecessary-type-conversion -- npm-package-arg types `registry` as boolean but omits it at runtime for non-registry specs
    registry: Boolean(parsed.registry),
    importPath,
  };
}

function parsePageSize(size: string): PageSize {
  const [width, height, ...others] = size.split(',');
  if (!width || others.length > 0) {
    throw new Error(`Cannot parse size: ${size}`);
  } else if (width && height) {
    return {
      width,
      height,
    };
  } else {
    return {
      format: width,
    };
  }
}

function parseFileMetadata({
  contentType,
  sourcePath,
  workspaceDir,
  themesDir,
  documentMetadataReader,
}: {
  contentType: ManuscriptMediaType;
  sourcePath: string;
  workspaceDir: string;
  themesDir?: string;
  documentMetadataReader?: DocumentMetadataReader;
}): { title?: string; themes?: ParsedTheme[] } {
  const sourceDir = upath.dirname(sourcePath);
  let title: string | undefined;
  let themes: ParsedTheme[] | undefined;
  if (documentMetadataReader) {
    const metadata = readMarkdownMetadata(sourcePath, documentMetadataReader);
    title = metadata.title;
    if (metadata.vfm?.theme && themesDir) {
      themes = [metadata.vfm.theme]
        .flat()
        .filter(
          (entry) =>
            !!entry && (typeof entry === 'string' || typeof entry === 'object'),
        )
        .map((theme) =>
          parseTheme({
            theme,
            context: sourceDir,
            workspaceDir,
            themesDir,
          }),
        );
    }
  } else if (
    contentType === 'text/html' ||
    contentType === 'application/xhtml+xml'
  ) {
    const content = fs.readFileSync(sourcePath, 'utf8');
    title = content.match(/<title>([^<]*)<\/title>/v)?.[1] || undefined;
  }
  return { title, themes };
}

export function parseCustomStyle({
  customStyle,
  entryContextDir,
}: {
  customStyle: string;
  entryContextDir: string;
}): string {
  if (isValidUri(customStyle)) {
    return customStyle;
  }
  const stylePath = upath.resolve(entryContextDir, customStyle);
  if (!pathContains(entryContextDir, stylePath)) {
    throw new Error(
      `Custom style file ${customStyle} is not in ${entryContextDir}. Make sure the file is located in the context directory or a subdirectory.`,
    );
  }
  if (!fs.existsSync(stylePath)) {
    throw new Error(`Custom style file not found: ${customStyle}`);
  }
  return pathToFileURL(stylePath).href.slice(
    pathToFileURL(entryContextDir).href.replace(/\/$/v, '').length + 1,
  );
}

export function resolveTaskConfig(
  config: ParsedBuildTask,
  options: InlineOptions,
): ResolvedTaskConfig {
  const context = options.cwd ?? defaultCwd;
  Logger.debug('resolveTaskConfig > context %s', context);

  const entryContextDir = config.entryContext
    ? upath.resolve(context, config.entryContext)
    : context;
  const language = config.language;
  const readingProgression = config.readingProgression;
  // oxlint-disable-next-line explicit-length-check -- `size` property is string and not the built-in property of Array
  const size = config.size ? parsePageSize(config.size) : undefined;
  const cropMarks = options.cropMarks ?? false;
  const bleed = options.bleed;
  const cropOffset = options.cropOffset;
  const css = options.css;
  const singleDoc = options.singleDoc ?? false;
  const quick = options.quick ?? false;
  const temporaryFilePrefix =
    config.temporaryFilePrefix ?? `.vs-${Date.now()}.`;

  const vfmOptions = {
    ...config?.vfm,
    hardLineBreaks: config?.vfm?.hardLineBreaks ?? false,
    disableFormatHtml: config?.vfm?.disableFormatHtml ?? false,
  };

  // 5 minutes
  const timeout = config.timeout ?? 300_000;
  const sandbox = options.sandbox ?? false;
  const browser = (() => {
    const type = config.browser?.type ?? 'chrome';
    const platform = detectBrowserPlatform();
    return {
      type,
      tag:
        config.browser?.tag ??
        (platform ? DEFAULT_BROWSER_VERSIONS[type][platform] : 'latest'),
      executablePath: options.executableBrowser,
      ...(options.browserUrl && { url: options.browserUrl }),
    };
  })();
  const proxyServer =
    options.proxyServer ?? process.env.HTTP_PROXY ?? undefined;
  const proxy = proxyServer
    ? {
        server: proxyServer,
        bypass: resolveProxyBypass(options.proxyBypass),
        username: options.proxyUser,
        password: options.proxyPass,
      }
    : undefined;
  const image = config.image ?? `${CONTAINER_URL}:${cliVersion}`;
  const viewer = config.viewer ?? undefined;
  const viewerParam = config.viewerParam ?? undefined;
  const logLevel = options.logLevel ?? 'silent';
  const ignoreHttpsErrors = options.ignoreHttpsErrors ?? false;
  const base = config.base ?? '/vivliostyle';
  const staticRoutes = config.static ?? {};
  const viteConfig = config.vite;
  const viteConfigFile = config.viteConfigFile ?? true;

  const customStyle =
    (options.style &&
      parseCustomStyle({ customStyle: options.style, entryContextDir })) ||
    undefined;
  const customUserStyle =
    (options.userStyle &&
      parseCustomStyle({ customStyle: options.userStyle, entryContextDir })) ||
    undefined;

  const outputs = ((): OutputConfig[] => {
    const resolveColorConversion = <T extends ImageConversionReplacement>(
      conversion: T,
    ): T => ({
      ...conversion,
      inputProfile:
        conversion.inputProfile === undefined
          ? undefined
          : upath.resolve(entryContextDir, conversion.inputProfile.trim()),
      ...(conversion.kind === 'icc'
        ? {
            outputProfile: upath.resolve(
              entryContextDir,
              conversion.outputProfile.trim(),
            ),
          }
        : {}),
    });
    type CmykOption = NonNullable<typeof config.pdfPostprocess>['cmyk'];
    const resolveCmykConfig = (cmykOption: CmykOption): CmykConfig | false => {
      const cmykObject =
        cmykOption && typeof cmykOption === 'object'
          ? cmykOption
          : options.cmyk && typeof options.cmyk === 'object'
            ? options.cmyk
            : undefined;
      if (cmykObject) {
        return {
          ifUnmappedColorsFound:
            cmykObject.ifUnmappedColorsFound ??
            // oxlint-disable-next-line typescript/no-deprecated -- preserve warnUnmapped behavior for existing configurations
            (cmykObject.warnUnmapped === false ? 'ignore' : 'warn'),
          ifIncompatibleImagesFound:
            cmykObject.ifIncompatibleImagesFound ?? 'warn',
          experimentalIfIncompatibleShadingsFound:
            cmykObject.experimentalIfIncompatibleShadingsFound ?? 'warn',
          // oxlint-disable-next-line typescript/no-deprecated -- preserve overrideMap behavior for existing configurations
          overrideMap: resolveMapEntries(cmykObject.overrideMap ?? []),
          reserveMap: resolveMapEntries(cmykObject.reserveMap ?? []),
          fallback:
            typeof cmykObject.fallback === 'object'
              ? resolveColorConversion(cmykObject.fallback)
              : cmykObject.fallback,
          mapOutput: cmykObject.mapOutput
            ? upath.resolve(context, cmykObject.mapOutput)
            : undefined,
        };
      }
      if (options.cmyk || cmykOption === true) {
        return {
          ifUnmappedColorsFound: 'warn',
          ifIncompatibleImagesFound: 'warn',
          experimentalIfIncompatibleShadingsFound: 'warn',
          overrideMap: [],
          reserveMap: [],
          fallback: undefined,
          mapOutput: undefined,
        };
      }
      return false;
    };

    type ReplaceImageOption = NonNullable<
      typeof config.pdfPostprocess
    >['replaceImage'];
    const resolveReplaceImageConfig = (
      replaceImageOption: ReplaceImageOption,
    ): ResolvedReplaceImageConfig => {
      if (!replaceImageOption) {
        return [];
      }
      const resolveReplaceFunction = (
        replaceFunction: ReplaceFunction,
        index: number,
      ): ResolvedReplaceFunction => ({
        replaceFunction,
        label: `[function#${index}]`,
      });
      const resolveImageConversionReplacement = (
        replacement: ImageConversionReplacement,
        index: number,
      ): ResolvedImageConversionReplacement => ({
        imageConversion: resolveColorConversion(replacement),
        label: `[function#${index}]`,
      });
      const resolveReplacement = (
        replacement: ReplaceFunction | ImageConversionReplacement,
        index: number,
      ): ResolvedReplacement =>
        typeof replacement === 'function'
          ? resolveReplaceFunction(replacement, index)
          : resolveImageConversionReplacement(replacement, index);
      const filesInEntryContext = replaceImageOption.some(
        (item) =>
          typeof item !== 'function' &&
          !v.is(ImageConversionReplacementSchema, item) &&
          item.source instanceof RegExp,
      )
        ? globSync('**/*', {
            cwd: entryContextDir,
            onlyFiles: true,
          })
        : [];
      return replaceImageOption.flatMap(
        (
          item,
          index,
        ):
          | ResolvedReplacement
          | ResolvedReplaceImageEntry
          | ResolvedReplaceImageEntry[] => {
          if (
            typeof item === 'function' ||
            v.is(ImageConversionReplacementSchema, item)
          ) {
            return resolveReplacement(item, index);
          }
          const { source, replacement } = item;
          const resolvedReplacement =
            typeof replacement === 'string'
              ? replacement
              : resolveReplacement(replacement, index);
          if (source instanceof RegExp) {
            const matcher = new RegExp(source.source, source.flags);
            return filesInEntryContext
              .filter((file) => {
                matcher.lastIndex = 0;
                return matcher.test(file);
              })
              .map((file) => {
                matcher.lastIndex = 0;
                return {
                  source: upath.resolve(entryContextDir, file),
                  replacement:
                    typeof resolvedReplacement === 'string'
                      ? upath.resolve(
                          entryContextDir,
                          file.replace(matcher, resolvedReplacement),
                        )
                      : resolvedReplacement,
                };
              });
          }
          return {
            source: upath.resolve(entryContextDir, source),
            replacement:
              typeof resolvedReplacement === 'string'
                ? upath.resolve(entryContextDir, resolvedReplacement)
                : resolvedReplacement,
          };
        },
      );
    };

    // Resolve preflight with priority:
    // CLI > pdfPostprocess.preflight > pdfPostprocess.pressReady > legacy pressReady
    const resolveDefaultPreflight = ():
      | 'press-ready'
      | 'press-ready-local'
      | undefined => {
      if (options.preflight) {
        return options.preflight;
      }
      const pp = config.pdfPostprocess;
      if (pp && 'preflight' in pp) {
        return pp.preflight;
      }
      // Fallback to legacy pressReady only if pdfPostprocess.pressReady is not set
      // oxlint-disable-next-line typescript/no-deprecated
      if (config.pressReady) {
        return 'press-ready';
      }
      return undefined;
    };

    // Resolve preflightOption with priority:
    // CLI > pdfPostprocess.preflightOption > []
    const resolveDefaultPreflightOption = (): string[] => {
      if (options.preflightOption) {
        return options.preflightOption;
      }
      return config.pdfPostprocess?.preflightOption ?? [];
    };

    const defaultPdfOptions: Omit<PdfOutput, 'path'> = {
      format: 'pdf',
      renderMode: options.renderMode ?? 'local',
      preflight: resolveDefaultPreflight(),
      preflightOption: resolveDefaultPreflightOption(),
      cmyk: resolveCmykConfig(config.pdfPostprocess?.cmyk),
      replaceImage: resolveReplaceImageConfig(
        config.pdfPostprocess?.replaceImage,
      ),
      defaultRgbProfile: config.pdfPostprocess?.defaultRgbProfile
        ? upath.resolve(
            entryContextDir,
            config.pdfPostprocess.defaultRgbProfile,
          )
        : undefined,
      pdfx: resolvePdfxConfig(config.pdfPostprocess?.pdfx, entryContextDir),
      experimentalReplaceShading:
        config.pdfPostprocess?.experimentalReplaceShading,
      experimentalShadingListOutput: config.pdfPostprocess
        ?.experimentalShadingListOutput
        ? upath.resolve(
            context,
            config.pdfPostprocess.experimentalShadingListOutput,
          )
        : undefined,
    };
    if (config.output) {
      return config.output.map((target): OutputConfig => {
        const outputPath = upath.resolve(context, target.path);
        const format = target.format;
        switch (format) {
          case 'pdf': {
            // Resolve output-level pdfPostprocess, with priority over build-level
            const targetPp = target.pdfPostprocess;
            const { pdfPostprocess: _, ...targetRest } = target;

            // Resolve preflight: output.pdfPostprocess > output.preflight > default
            /* oxlint-disable typescript/no-deprecated */
            const resolvedPreflight = (() => {
              if (options.preflight) {
                return options.preflight;
              }
              if (targetPp?.preflight) {
                return targetPp.preflight;
              }
              if (target.preflight) {
                return target.preflight;
              }
              return defaultPdfOptions.preflight;
            })();

            // Resolve preflightOption: output.pdfPostprocess > output.preflightOption > default
            const resolvedPreflightOption = (() => {
              if (options.preflightOption) {
                return options.preflightOption;
              }
              if (targetPp?.preflightOption) {
                return targetPp.preflightOption;
              }
              if (target.preflightOption) {
                return target.preflightOption;
              }
              return defaultPdfOptions.preflightOption;
            })();
            /* oxlint-enable typescript/no-deprecated */

            // Resolve cmyk: output.pdfPostprocess > build.pdfPostprocess
            const resolvedCmyk =
              targetPp?.cmyk === undefined
                ? defaultPdfOptions.cmyk
                : resolveCmykConfig(targetPp.cmyk);

            // Resolve replaceImage: output.pdfPostprocess > build.pdfPostprocess
            const resolvedReplaceImage =
              targetPp?.replaceImage === undefined
                ? defaultPdfOptions.replaceImage
                : resolveReplaceImageConfig(targetPp.replaceImage);

            return {
              ...defaultPdfOptions,
              ...targetRest,
              format,
              path: outputPath,
              preflight: resolvedPreflight,
              preflightOption: resolvedPreflightOption,
              cmyk: resolvedCmyk,
              replaceImage: resolvedReplaceImage,
              defaultRgbProfile: targetPp?.defaultRgbProfile
                ? upath.resolve(entryContextDir, targetPp.defaultRgbProfile)
                : defaultPdfOptions.defaultRgbProfile,
              pdfx:
                targetPp?.pdfx === undefined
                  ? defaultPdfOptions.pdfx
                  : resolvePdfxConfig(targetPp.pdfx, entryContextDir),
              experimentalReplaceShading:
                targetPp?.experimentalReplaceShading ??
                defaultPdfOptions.experimentalReplaceShading,
              experimentalShadingListOutput:
                targetPp?.experimentalShadingListOutput
                  ? upath.resolve(
                      context,
                      targetPp.experimentalShadingListOutput,
                    )
                  : defaultPdfOptions.experimentalShadingListOutput,
            };
          }
          case 'epub':
            return {
              ...target,
              format,
              path: outputPath,
              version: EPUB_OUTPUT_VERSION,
            };
          case 'webpub':
            return {
              ...target,
              format,
              path: outputPath,
            };
          default:
            return format satisfies never;
        }
      });
    }
    // Outputs a pdf file if any output configuration is not set
    const filename = config.title ? `${config.title}.pdf` : 'output.pdf';
    return [
      {
        ...defaultPdfOptions,
        path: upath.resolve(context, filename),
      },
    ];
  })();

  if (browser.url) {
    if (
      outputs.some(
        (target) => target.format === 'pdf' && target.renderMode === 'docker',
      )
    ) {
      throw new Error(
        '--browser-url cannot be used with Docker PDF rendering.',
      );
    }
    if (browser.type === 'firefox') {
      throw new Error(
        '--browser-url requires Chromium and cannot be used with Firefox.',
      );
    }
    const launchOptions = [
      browser.executablePath && '--executable-browser',
      config.browser?.tag !== undefined && '--browser with a version',
      sandbox && '--sandbox',
      options.proxyServer !== undefined && '--proxy-server',
      options.proxyBypass !== undefined && '--proxy-bypass',
      options.proxyUser !== undefined && '--proxy-user',
      options.proxyPass !== undefined && '--proxy-pass',
      ignoreHttpsErrors && '--ignore-https-errors',
    ].filter(Boolean);
    if (launchOptions.length > 0) {
      throw new Error(
        `--browser-url cannot be used with ${launchOptions.join(', ')}. Configure the running Chromium when launching it.`,
      );
    }
  }

  const { server, rootUrl } = (() => {
    let host = config.server?.host ?? false;
    // oxlint-disable-next-line typescript/prefer-nullish-coalescing
    const allowedHosts = config.server?.allowedHosts || [];
    const port = config.server?.port ?? 13000;
    if (
      outputs.some(
        (target) => target.format === 'pdf' && target.renderMode === 'docker',
      ) &&
      !isInContainer()
    ) {
      // Docker render mode requires wildcard host to allow access from the container
      host = true;
      if (
        Array.isArray(allowedHosts) &&
        !allowedHosts.includes(CONTAINER_LOCAL_HOSTNAME)
      ) {
        allowedHosts.push(CONTAINER_LOCAL_HOSTNAME);
      }
    }
    const rootHostname = host
      ? host === true
        ? '0.0.0.0'
        : host
      : 'localhost';
    return {
      server: {
        host,
        port,
        proxy: config.server?.proxy ?? {},
        allowedHosts,
      } satisfies ResolvedTaskConfig['server'],
      rootUrl: `http://${rootHostname}:${port}`,
    };
  })();

  const cover = config.cover && {
    src: upath.resolve(entryContextDir, config.cover.src),
    name: config.cover.name || COVER_HTML_IMAGE_ALT,
  };

  const copyAsset = {
    // oxlint-disable-next-line typescript/no-deprecated
    includes: config.copyAsset?.includes ?? config.includeAssets ?? [],
    excludes: config.copyAsset?.excludes ?? [],
    fileExtensions: [
      ...new Set([
        ...DEFAULT_ASSET_EXTENSIONS,
        ...(config.copyAsset?.includeFileExtensions ?? []),
      ]),
    ].filter(
      (ext) => !(config.copyAsset?.excludeFileExtensions ?? []).includes(ext),
    ),
  };

  const themeIndexes = new Set<ParsedTheme>();
  const { input } = options;
  const projectConfig =
    !options.config && input
      ? resolveSingleInputConfig({
          config,
          input,
          context,
          temporaryFilePrefix,
          themeIndexes,
          base,
        })
      : resolveComposedProjectConfig({
          config,
          context,
          entryContextDir,
          outputs,
          temporaryFilePrefix,
          themeIndexes,
          cover,
        });

  // Check overwrites
  for (const output of outputs) {
    const relPath = upath.relative(context, output.path);
    if (
      pathContains(output.path, entryContextDir) ||
      pathEquals(output.path, entryContextDir)
    ) {
      throw new Error(
        `The output path is set to "${relPath}", but this will overwrite the original manuscript file. Please specify a different path.`,
      );
    }
    if (
      pathContains(output.path, projectConfig.workspaceDir) ||
      pathEquals(output.path, projectConfig.workspaceDir)
    ) {
      throw new Error(
        `The output path is set to "${relPath}", but this will overwrite the working directory of Vivliostyle. Please specify a different path.`,
      );
    }
  }
  const postcss =
    (typeof config.css?.postcss === 'string'
      ? upath.resolve(context, config.css.postcss)
      : config.css?.postcss) ?? projectConfig.serverRootDir;

  const { entries, workspaceDir } = projectConfig;
  const duplicatedTarget = entries.find(
    (v1, i) => entries.findLastIndex((v2) => v1.target === v2.target) !== i,
  )?.target;
  if (duplicatedTarget) {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the find predicate guarantees a file source
    const sourceFile = entries.find(
      (entry) =>
        entry.target === duplicatedTarget && entry.source?.type === 'file',
    )?.source as FileEntrySource | undefined;
    throw new Error(
      `The output path "${upath.relative(workspaceDir, duplicatedTarget)}" will overwrite existing content.` +
        (sourceFile
          ? ` Please choose a different name for the source file: ${sourceFile.pathname}`
          : ''),
    );
  }

  const resolvedConfig = {
    ...projectConfig,
    entryContextDir,
    outputs,
    themeIndexes,
    copyAsset,
    temporaryFilePrefix,
    size,
    cropMarks,
    bleed,
    cropOffset,
    css,
    customStyle,
    customUserStyle,
    singleDoc,
    quick,
    language,
    readingProgression,
    vfmOptions,
    postcss,
    cover,
    timeout,
    sandbox,
    browser,
    proxy,
    image,
    viewer,
    viewerParam,
    logLevel,
    ignoreHttpsErrors,
    base,
    server,
    static: staticRoutes,
    rootUrl,
    viteConfig,
    viteConfigFile,
  } satisfies ResolvedTaskConfig;
  return resolvedConfig;
}

type ProjectConfig = Pick<
  ResolvedTaskConfig,
  | 'serverRootDir'
  | 'workspaceDir'
  | 'themesDir'
  | 'entries'
  | 'input'
  | 'viewerInput'
  | 'exportAliases'
  | 'title'
  | 'author'
>;

function resolveSingleInputConfig({
  config,
  input,
  context,
  temporaryFilePrefix,
  themeIndexes,
  base,
}: Pick<ResolvedTaskConfig, 'temporaryFilePrefix' | 'themeIndexes' | 'base'> & {
  config: ParsedBuildTask;
  input: NonNullable<InlineOptions['input']>;
  context: string;
}): ProjectConfig {
  Logger.debug('entering single entry config mode');

  let serverRootDir: string | UseTemporaryServerRoot;
  let sourcePath: string;
  let workspaceDir: string;
  const inputFormat = input.format;
  const title = config?.title;
  const author = config?.author;
  const entries: ParsedEntry[] = [];
  const exportAliases: { source: string; target: string }[] = [];

  let isLocalResource = true;
  if (isValidUri(input.entry)) {
    const url = new URL(input.entry);
    if (url.protocol === 'file:') {
      sourcePath = fileURLToPath(url);
    } else {
      isLocalResource = false;
      sourcePath = input.entry;
    }
  } else {
    sourcePath = upath.resolve(context, input.entry);
  }
  if (isLocalResource) {
    // Check file exists
    statFileSync(sourcePath);
    switch (input.format) {
      case 'webbook':
      case 'markdown':
      case 'pub-manifest':
      case 'epub':
        workspaceDir = upath.dirname(sourcePath);
        break;
      case 'epub-opf': {
        const rootDir = getEpubRootDir(sourcePath);
        if (!rootDir) {
          throw new Error(
            `Could not determine the EPUB root directory for the OPF file: ${sourcePath}`,
          );
        }
        workspaceDir = rootDir;
        break;
      }
      default:
        return input.format satisfies never;
    }
    serverRootDir = workspaceDir;
  } else {
    serverRootDir = UseTemporaryServerRoot;
    workspaceDir = context;
  }
  const themesDir = upath.resolve(workspaceDir, 'themes');

  if (input.format === 'markdown') {
    // Single input file; create temporary file
    const contentType = 'text/markdown';
    const documentProcessor = {
      processorFactory: config.documentProcessor ?? VFM,
      metadataReader: config.documentMetadataReader ?? readMetadata,
    } satisfies DocumentProcessor;
    const metadata = parseFileMetadata({
      contentType,
      sourcePath,
      workspaceDir,
      documentMetadataReader: documentProcessor.metadataReader,
    });
    const target = toHtmlExtension(
      upath.resolve(
        workspaceDir,
        `${temporaryFilePrefix}${upath.basename(sourcePath)}`,
      ),
    );
    touchTmpFile(target);
    const themes =
      metadata.themes ??
      config.theme?.map((theme) =>
        parseTheme({
          theme,
          context,
          workspaceDir,
          themesDir,
        }),
      ) ??
      [];
    themes.forEach((t) => {
      themeIndexes.add(t);
    });
    entries.push({
      contentType,
      source: {
        type: 'file',
        pathname: sourcePath,
        contentType,
        documentProcessor,
      },
      target,
      title: metadata.title,
      themes,
    });
    exportAliases.push({
      source: target,
      target: upath.resolve(
        upath.dirname(target),
        toHtmlExtension(upath.basename(sourcePath)),
      ),
    });
  }

  let fallbackTitle: string | undefined;
  let viewerInput: ViewerInputConfig;

  if (inputFormat === 'markdown') {
    // create temporary manifest file
    const manifestPath = upath.resolve(
      workspaceDir,
      `${temporaryFilePrefix}${MANIFEST_FILENAME}`,
    );
    touchTmpFile(manifestPath);
    exportAliases.push({
      source: manifestPath,
      target: upath.resolve(workspaceDir, MANIFEST_FILENAME),
    });
    fallbackTitle =
      entries.length === 1 && entries[0].title
        ? entries[0].title
        : upath.basename(sourcePath);
    viewerInput = {
      type: 'webpub',
      manifestPath,
      needToGenerateManifest: true,
    };
  } else if (inputFormat === 'webbook') {
    let webbookEntryUrl: string;
    let webbookPath: string | undefined;
    if (isValidUri(sourcePath)) {
      const url = new URL(sourcePath);
      webbookEntryUrl = url.href;
    } else {
      const rootFileUrl = pathToFileURL(workspaceDir).href;
      const urlPath = pathToFileURL(sourcePath).href.slice(rootFileUrl.length);
      webbookEntryUrl = `${base}${urlPath}`;
      webbookPath = sourcePath;
    }
    viewerInput = { type: 'webbook', webbookEntryUrl, webbookPath };
  } else if (inputFormat === 'pub-manifest') {
    viewerInput = {
      type: 'webpub',
      manifestPath: sourcePath,
      needToGenerateManifest: false,
    };
  } else if (inputFormat === 'epub-opf') {
    viewerInput = { type: 'epub-opf', epubOpfPath: sourcePath };
  } else if (inputFormat === 'epub') {
    viewerInput = {
      type: 'epub',
      epubPath: sourcePath,
      epubTmpOutputDir: upath.join(
        sourcePath,
        `../${temporaryFilePrefix}${upath.basename(sourcePath)}`,
      ),
    };
  } else {
    return inputFormat satisfies never;
  }

  return {
    serverRootDir,
    workspaceDir,
    themesDir,
    entries,
    input: {
      format: inputFormat,
      entry: sourcePath,
    },
    viewerInput,
    exportAliases,
    title: title || fallbackTitle,
    author,
  };
}

function resolveComposedProjectConfig({
  config,
  context,
  entryContextDir,
  outputs,
  temporaryFilePrefix,
  themeIndexes,
  cover,
}: Pick<
  ResolvedTaskConfig,
  | 'entryContextDir'
  | 'outputs'
  | 'temporaryFilePrefix'
  | 'themeIndexes'
  | 'cover'
> & { config: ParsedBuildTask; context: string }): ProjectConfig {
  Logger.debug('entering composed project config mode');

  const workspaceDir = upath.resolve(
    context,
    config.workspaceDir ?? '.vivliostyle',
  );
  const themesDir = upath.resolve(workspaceDir, 'themes');
  const pkgJsonPath = upath.resolve(context, 'package.json');
  const pkgJson = fs.existsSync(pkgJsonPath)
    ? readPackageJson(pkgJsonPath)
    : undefined;
  if (pkgJson) {
    Logger.debug('located package.json path', pkgJsonPath);
  }
  const exportAliases: { source: string; target: string }[] = [];

  const rootThemes =
    config.theme?.map((theme) =>
      parseTheme({
        theme,
        context,
        workspaceDir,
        themesDir,
      }),
    ) ?? [];
  rootThemes.forEach((t) => {
    themeIndexes.add(t);
  });
  const tocConfig = {
    // oxlint-disable-next-line typescript/no-deprecated
    tocTitle: config.toc?.title ?? config?.tocTitle ?? TOC_TITLE,
    ...(config.toc?.compose && {
      compose: config.toc.compose,
    }),
    target: upath.resolve(workspaceDir, config.toc?.htmlPath ?? TOC_FILENAME),
    sectionDepth: config.toc?.sectionDepth ?? 0,
    transform: {
      transformDocumentList: config.toc?.transformDocumentList,
      transformSectionList: config.toc?.transformSectionList,
    },
  };
  const coverHtml =
    config.cover &&
    ('htmlPath' in config.cover && !config.cover.htmlPath
      ? undefined
      : upath.resolve(
          workspaceDir,
          config.cover?.htmlPath || COVER_HTML_FILENAME,
        ));

  const ensureCoverImage = (src?: string) => {
    const absPath = src && upath.resolve(entryContextDir, src);
    if (absPath) {
      statFileSync(absPath, {
        errorMessage: 'Specified cover image does not exist',
      });
    }
    return absPath;
  };

  const pkgAuthor = pkgJson?.author;
  const projectTitle: string | undefined = config?.title ?? pkgJson?.name;
  const projectAuthor: string | undefined =
    config?.author ?? (typeof pkgAuthor === 'string' ? pkgAuthor : undefined);

  const rootDocumentProcessor = {
    processorFactory: config.documentProcessor ?? VFM,
    metadataReader: config.documentMetadataReader ?? readMetadata,
  } satisfies DocumentProcessor;

  const isContentsEntry = (entry: EntryConfig): entry is ContentsEntryConfig =>
    entry.rel === 'contents';
  const isCoverEntry = (entry: EntryConfig): entry is CoverEntryConfig =>
    entry.rel === 'cover';
  const isArticleEntry = (entry: EntryConfig): entry is ArticleEntryConfig =>
    !isContentsEntry(entry) && !isCoverEntry(entry);

  function parseEntry(entry: EntryConfig): ParsedEntry {
    const getInputInfo = (
      entryPath: string,
    ):
      | (FileEntrySource & { metadata: ReturnType<typeof parseFileMetadata> })
      | (UriEntrySource & { metadata?: undefined }) => {
      if (/^https?:/v.test(entryPath)) {
        return {
          type: 'uri',
          href: entryPath,
          rootDir: upath.join(workspaceDir, new URL(entryPath).host),
        };
      } else if (entryPath.startsWith('/')) {
        return {
          type: 'uri',
          href: entryPath,
          rootDir: upath.join(workspaceDir, 'localhost'),
        };
      }
      const pathname = upath.resolve(entryContextDir, entryPath);
      statFileSync(pathname);
      const rawContentType = mime(pathname);

      const documentProcessor = {
        processorFactory:
          ('documentProcessor' in entry && entry.documentProcessor) ||
          rootDocumentProcessor.processorFactory,
        metadataReader:
          ('documentMetadataReader' in entry && entry.documentMetadataReader) ||
          rootDocumentProcessor.metadataReader,
      } satisfies DocumentProcessor;
      // If custom documentProcessor is provided, allow any text-based content type
      const hasCustomProcessor =
        documentProcessor.processorFactory !== VFM ||
        documentProcessor.metadataReader !== readMetadata;
      const needsCustomContentType =
        hasCustomProcessor &&
        rawContentType !== 'text/markdown' &&
        rawContentType !== 'text/html' &&
        rawContentType !== 'application/xhtml+xml';
      const contentType = needsCustomContentType
        ? 'text/x-vivliostyle-custom'
        : rawContentType;
      if (!isManuscriptMediaType(contentType) || contentType === 'text/plain') {
        throw new Error(
          `Invalid manuscript type ${rawContentType} detected: ${entryPath}`,
        );
      }

      const useDocumentProcessor =
        contentType === 'text/markdown' ||
        contentType === 'text/x-vivliostyle-custom';
      return {
        type: 'file',
        pathname,
        contentType,
        metadata: parseFileMetadata({
          contentType,
          sourcePath: pathname,
          workspaceDir,
          themesDir,
          documentMetadataReader: useDocumentProcessor
            ? documentProcessor.metadataReader
            : undefined,
        }),
        ...(useDocumentProcessor && { documentProcessor }),
      };
    };

    const getTargetPath = (source: EntrySource) => {
      switch (source.type) {
        case 'file':
          return upath.resolve(
            workspaceDir,
            toHtmlExtension(upath.relative(entryContextDir, source.pathname)),
          );
        case 'uri': {
          const url = new URL(source.href, 'a://dummy');
          let pathname = url.pathname;
          if (!/\.\w+$/v.test(pathname)) {
            pathname = `${pathname.replace(/\/$/v, '')}/index.html`;
          }
          return upath.join(source.rootDir, pathname);
        }
        default:
          return source satisfies never;
      }
    };

    if ((isContentsEntry(entry) || isCoverEntry(entry)) && entry.path) {
      const source = upath.resolve(entryContextDir, entry.path);
      try {
        statFileSync(source);
        /* v8 ignore next 10 */
      } catch (error) {
        // For backward compatibility, we allow missing files then assume that option as `output` field.
        Logger.logWarn(
          `The "path" option is set but the file does not exist: ${source}\nMaybe you want to set the "output" field instead.`,
        );
        entry.output = entry.path;
        entry.path = undefined;
      }
    }

    if (isContentsEntry(entry)) {
      const inputInfo = entry.path ? getInputInfo(entry.path) : undefined;
      const { metadata, ...template } = inputInfo ?? {};
      let target = entry.output
        ? upath.resolve(workspaceDir, entry.output)
        : inputInfo && getTargetPath(inputInfo);
      const themes = entry.theme
        ? [entry.theme].flat().map((theme) =>
            parseTheme({
              theme,
              context,
              workspaceDir,
              themesDir,
            }),
          )
        : (metadata?.themes ?? [...rootThemes]);
      themes.forEach((t) => {
        themeIndexes.add(t);
      });
      target ??= tocConfig.target;
      if (
        inputInfo?.type === 'file' &&
        pathEquals(inputInfo.pathname, target)
      ) {
        const tmpPath = upath.resolve(
          upath.dirname(target),
          `${temporaryFilePrefix}${upath.basename(target)}`,
        );
        exportAliases.push({ source: tmpPath, target });
        touchTmpFile(tmpPath);
        target = tmpPath;
      }
      const parsedEntry: ContentsEntry = {
        rel: 'contents',
        ...tocConfig,
        target,
        title: entry.title ?? metadata?.title ?? projectTitle,
        themes,
        pageBreakBefore: entry.pageBreakBefore,
        pageCounterReset: entry.pageCounterReset,
        ...('type' in template && { template }),
      };
      return parsedEntry;
    }

    if (isCoverEntry(entry)) {
      const inputInfo = entry.path ? getInputInfo(entry.path) : undefined;
      const { metadata, ...template } = inputInfo ?? {};
      let target = entry.output
        ? upath.resolve(workspaceDir, entry.output)
        : inputInfo && getTargetPath(inputInfo);
      // Don't inherit rootThemes for cover documents
      const themes = entry.theme
        ? [entry.theme].flat().map((theme) =>
            parseTheme({
              theme,
              context,
              workspaceDir,
              themesDir,
            }),
          )
        : (metadata?.themes ?? []);
      themes.forEach((t) => {
        themeIndexes.add(t);
      });
      const coverImageSrc = ensureCoverImage(entry.imageSrc || cover?.src);
      if (!coverImageSrc) {
        throw new Error(
          `A CoverEntryConfig is set in the entry list but a location of cover file is not set. Please set 'cover' property in your config file.`,
        );
      }
      target ??= upath.resolve(
        workspaceDir,
        entry.path || coverHtml || COVER_HTML_FILENAME,
      );
      if (
        inputInfo?.type === 'file' &&
        pathEquals(inputInfo.pathname, target)
      ) {
        const tmpPath = upath.resolve(
          upath.dirname(target),
          `${temporaryFilePrefix}${upath.basename(target)}`,
        );
        exportAliases.push({ source: tmpPath, target });
        touchTmpFile(tmpPath);
        target = tmpPath;
      }
      const parsedEntry: CoverEntry = {
        rel: 'cover',
        target,
        title: entry.title ?? metadata?.title ?? projectTitle,
        themes,
        coverImageSrc,
        coverImageAlt: entry.imageAlt || cover?.name || COVER_HTML_IMAGE_ALT,
        pageBreakBefore: entry.pageBreakBefore,
        ...('type' in template && { template }),
      };
      return parsedEntry;
    }

    if (isArticleEntry(entry)) {
      const inputInfo = getInputInfo(entry.path);
      const { metadata, ...source } = inputInfo;
      const target = entry.output
        ? upath.resolve(workspaceDir, entry.output)
        : getTargetPath(inputInfo);
      const themes = entry.theme
        ? [entry.theme]
            .flat()
            .map((theme) =>
              parseTheme({ theme, context, workspaceDir, themesDir }),
            )
        : (metadata?.themes ?? [...rootThemes]);
      themes.forEach((t) => {
        themeIndexes.add(t);
      });

      const parsedEntry: ManuscriptEntry = {
        contentType:
          inputInfo.type === 'file' ? inputInfo.contentType : 'text/html',
        source,
        target,
        title: entry.title ?? metadata?.title ?? projectTitle,
        themes,
        ...(entry.rel && { rel: entry.rel }),
      };
      return parsedEntry;
    }

    /* v8 ignore next */
    return entry satisfies never;
  }

  const entries = config.entry.map(parseEntry);

  let fallbackProjectTitle: string | undefined;
  if (!projectTitle) {
    if (entries.length === 1 && entries[0].title) {
      fallbackProjectTitle = entries[0].title;
    } else {
      fallbackProjectTitle = upath.basename(outputs[0].path);
    }
  }
  if (!!config?.toc && entries.every(({ rel }) => rel !== 'contents')) {
    entries.unshift({
      rel: 'contents',
      ...tocConfig,
      themes: [...rootThemes],
    });
  }
  if (cover && coverHtml && entries.every(({ rel }) => rel !== 'cover')) {
    const coverImageSrc = ensureCoverImage(cover.src);
    /* v8 ignore next 5 */
    if (!coverImageSrc) {
      throw new Error(
        `A cover is set but a location of cover file is not set. Please set 'cover' property in your config file.`,
      );
    }
    entries.unshift({
      rel: 'cover',
      target: coverHtml,
      title: projectTitle,
      // Don't inherit rootThemes for cover documents
      themes: [],
      coverImageSrc,
      coverImageAlt: cover.name,
    });
  }

  return {
    serverRootDir: context,
    workspaceDir,
    themesDir,
    entries,
    input: {
      format: 'pub-manifest',
      entry: upath.join(workspaceDir, MANIFEST_FILENAME),
    },
    viewerInput: {
      type: 'webpub',
      manifestPath: upath.join(workspaceDir, MANIFEST_FILENAME),
      needToGenerateManifest: true,
    },
    exportAliases,
    title: projectTitle || fallbackProjectTitle,
    author: projectAuthor,
  };
}
