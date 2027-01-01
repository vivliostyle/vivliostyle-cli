import fs from 'node:fs';

import postcss from 'postcss';
import postcssrc from 'postcss-load-config';
import valueParser from 'postcss-value-parser';
import { exports as resolvePackageExports } from 'resolve.exports';
import {
  intersects as semverIntersects,
  satisfies as semverSatisfies,
  validRange as semverValidRange,
} from 'semver';
import upath from 'upath';

import type {
  ParsedTheme,
  ResolvedTaskConfig,
  UriTheme,
} from '../config/resolve.js';
import { Logger } from '../logger.js';
import { createFetch } from '../npm.js';
import {
  DetailError,
  findOwnPackageDir,
  findPackageDir,
  getFormattedError,
  isFileSync,
  isValidUri,
  pathContains,
  pathEquals,
  readPackageJson,
  toError,
} from '../util.js';

export interface CssBareImportResolution {
  file: string;
  pkgName: string;
  pkgDir: string;
  /** The importer belongs to the resolved package (Node.js-style self-referencing) */
  self: boolean;
}

export interface BareImportSpecifier {
  pkgName: string;
  version: string | undefined;
  subpath: string;
}

/**
 * Returns undefined for specifiers that must keep the standard CSS URL
 * semantics (relative or absolute URLs). The package name may carry an
 * npm-style version specifier, e.g. `@scope/pkg@^1.0.0/theme.css`.
 */
export function parseBareImportSpecifier(
  specifier: string,
): BareImportSpecifier | undefined {
  if (!specifier || isValidUri(specifier) || /^[.\/]/v.test(specifier)) {
    return undefined;
  }
  const matched = specifier.match(
    /^(@[^\/@]+\/[^\/@]+|[^@\/][^\/@]*)(?:@([^\/]+))?(?:\/(.*))?$/v,
  );
  if (!matched) {
    return undefined;
  }
  return {
    pkgName: matched[1],
    version: matched[2],
    subpath: matched[3] ?? '',
  };
}

function stripUrlQuery(specifier: string): string {
  return specifier.split(/[?#]/v)[0];
}

export function resolveLocalStyleFile(
  pathCandidate: string,
  contextDir: string,
): string | undefined {
  const file = upath.resolve(contextDir, pathCandidate);
  return file.endsWith('.css') && isFileSync(file) ? file : undefined;
}

/**
 * Resolve an `@import` specifier, which may be percent-encoded, to a file
 * relative to the importing stylesheet.
 */
function resolveLocalImport(
  specifier: string,
  importer: string,
): string | undefined {
  let pathname = stripUrlQuery(specifier);
  try {
    pathname = decodeURI(pathname);
  } catch {
    // Keep the path that is not percent-encoded
  }
  return resolveLocalStyleFile(pathname, upath.dirname(importer));
}

function findThemePackageDir({
  pkgName,
  importerDir,
  scopeDir,
  themesDir,
}: {
  pkgName: string;
  importerDir: string;
  /** The directory the importer belongs to, which may differ from its physical location */
  scopeDir: string;
  themesDir: string;
}): Pick<CssBareImportResolution, 'pkgDir' | 'self'> | undefined {
  const pkgDir =
    // Importers inside the themes directory resolve against their own tree
    // first so that nested node_modules layouts are respected
    findPackageDir(pkgName, importerDir, { boundary: themesDir }) ??
    // The themes directory takes precedence over the project node_modules
    findPackageDir(pkgName, themesDir, { boundary: themesDir });
  if (pkgDir) {
    return { pkgDir, self: false };
  }
  const ownPkgDir = findOwnPackageDir(pkgName, scopeDir);
  if (ownPkgDir) {
    return { pkgDir: ownPkgDir, self: true };
  }
  // Fall back to the Node.js style resolution walking up from the importer
  const projectPkgDir = findPackageDir(pkgName, importerDir);
  return projectPkgDir ? { pkgDir: projectPkgDir, self: false } : undefined;
}

function resolveExportsSubpath(
  pkgDir: string,
  subpath: '.' | `./${string}`,
): string | undefined {
  const pkgJson = readPackageJson(upath.join(pkgDir, 'package.json'));
  if (pkgJson.exports === undefined || pkgJson.exports === null) {
    return undefined;
  }
  let targets: string[] | undefined;
  try {
    targets =
      resolvePackageExports(pkgJson, subpath, {
        unsafe: true,
        conditions: ['style'],
      }) ?? undefined;
  } catch (error) {
    throw new DetailError(
      `The path ${subpath} is not exported from the package: ${pkgJson.name}`,
      toError(error).message,
    );
  }
  const target = targets?.[0];
  if (!target) {
    return undefined;
  }
  const file = upath.join(pkgDir, target);
  if (!pathContains(pkgDir, file)) {
    throw new DetailError(
      `The exported path ${subpath} escapes the package directory: ${pkgJson.name}`,
      `Resolved to ${file}`,
    );
  }
  if (!fs.existsSync(file)) {
    throw new DetailError(
      `The exported path ${subpath} does not exist in the package: ${pkgJson.name}`,
      `Resolved to ${file}`,
    );
  }
  return file;
}

export function resolvePackageCssEntry(pkgDir: string): string {
  const pkgJson = readPackageJson(upath.join(pkgDir, 'package.json'));
  const declaredStyle = pkgJson.vivliostyle?.theme?.style ?? pkgJson.style;
  if (declaredStyle) {
    const file = upath.join(pkgDir, declaredStyle);
    if (!fs.existsSync(file)) {
      throw new DetailError(
        `Could not find a style file for the theme: ${pkgJson.name}.`,
        `The declared style file does not exist: ${file}`,
      );
    }
    return file;
  }
  let exported: string | undefined;
  try {
    exported = resolveExportsSubpath(pkgDir, '.');
  } catch {
    // Fall back to the main field when the root subpath is not exported
  }
  // Accept only stylesheet results; the default condition may resolve the
  // root subpath to a JavaScript entry point
  if (exported?.endsWith('.css')) {
    return exported;
  }
  if (pkgJson.main) {
    const file = upath.join(pkgDir, pkgJson.main);
    if (fs.existsSync(file)) {
      return file;
    }
  }
  throw new DetailError(
    `Could not find a style file for the theme: ${pkgJson.name}.`,
    'Please ensure this package satisfies a `vivliostyle.theme.style` property.',
  );
}

export function resolvePackageCssSubpath(
  pkgDir: string,
  subpath: string,
): string {
  const normalized = upath.normalize(subpath);
  const exported = resolveExportsSubpath(pkgDir, `./${normalized}`);
  if (exported) {
    return exported;
  }
  const file = upath.join(pkgDir, normalized);
  if (!pathContains(pkgDir, file)) {
    throw new DetailError(
      `The path ${subpath} escapes the package directory`,
      `Resolved to ${file}`,
    );
  }
  if (!isFileSync(file)) {
    throw new DetailError(
      `Could not find the imported path in the package: ${subpath}`,
      `Expected file location: ${file}`,
    );
  }
  return file;
}

export class ThemeCssResolver {
  #entryContextDir: string;
  #workspaceDir: string;
  #themesDir: string;
  #mounts = new Map<string, string>();
  #checkedVersions = new Set<string>();

  constructor({
    entryContextDir,
    workspaceDir,
    themesDir,
  }: Pick<
    ResolvedTaskConfig,
    'entryContextDir' | 'workspaceDir' | 'themesDir'
  >) {
    this.#entryContextDir = entryContextDir;
    this.#workspaceDir = workspaceDir;
    this.#themesDir = themesDir;
  }

  /** Mapping of package names to package root directories located outside the workspace */
  get mounts(): ReadonlyMap<string, string> {
    return this.#mounts;
  }

  resolveBareImport(
    specifier: string,
    importer: string,
  ): CssBareImportResolution {
    const parsed = parseBareImportSpecifier(specifier);
    if (!parsed) {
      throw new Error(`Invalid import specifier: ${specifier}`);
    }
    const { pkgName, version, subpath } = parsed;
    const importerDir = upath.dirname(importer);
    const found = findThemePackageDir({
      pkgName,
      importerDir,
      scopeDir: this.#sourceDirOf(importerDir),
      themesDir: this.#themesDir,
    });
    if (!found) {
      throw new DetailError(
        `Could not resolve the CSS import: ${specifier} (imported from ${importer})`,
        [
          'The specifier was not found as a file relative to the importing stylesheet,',
          `and the package is not installed: ${pkgName}`,
          `To fix this, install the package in your project: npm install ${version ? `${pkgName}@${version}` : pkgName}`,
        ].join('\n'),
      );
    }
    const { pkgDir, self } = found;
    if (version) {
      this.#warnUnsatisfiedVersion(pkgName, version, pkgDir);
    }
    const file = subpath
      ? resolvePackageCssSubpath(pkgDir, stripUrlQuery(subpath))
      : resolvePackageCssEntry(pkgDir);
    return { file, pkgName, pkgDir, self };
  }

  /**
   * File themes are transformed from their workspace copies, which mirror
   * the layout of the entry context. The package containing a copy is
   * determined at its source location, as the workspace may be placed
   * outside of the package (or the project).
   */
  #sourceDirOf(importerDir: string): string {
    const isInside = (parent: string) =>
      pathEquals(parent, importerDir) || pathContains(parent, importerDir);
    if (isInside(this.#themesDir) || !isInside(this.#workspaceDir)) {
      return importerDir;
    }
    return upath.join(
      this.#entryContextDir,
      upath.relative(this.#workspaceDir, importerDir),
    );
  }

  #warnUnsatisfiedVersion(
    pkgName: string,
    version: string,
    pkgDir: string,
  ): void {
    const requested = `${pkgName}@${version}`;
    if (this.#checkedVersions.has(requested) || !semverValidRange(version)) {
      return;
    }
    this.#checkedVersions.add(requested);
    const installed = readPackageJson(
      upath.join(pkgDir, 'package.json'),
    ).version;
    if (
      !installed ||
      semverSatisfies(installed, version, { includePrerelease: true })
    ) {
      return;
    }
    Logger.logWarn(
      `The installed theme package ${pkgName}@${installed} does not satisfy the requested version: ${requested}`,
    );
  }

  /**
   * Map a resolved file to its location on the server URL space (rooted at
   * the workspace directory).
   */
  urlPathOf({ file, pkgName, pkgDir, self }: CssBareImportResolution): string {
    if (pathContains(this.#themesDir, file)) {
      return `/${upath.relative(this.#workspaceDir, file)}`;
    }
    if (self) {
      // A self-reference stays inside the package like a relative import:
      // files under the entry context are served in place and copied to the
      // workspace and the outputs along with the importing stylesheet, so
      // mounting the package (which may be the whole project) is unnecessary
      for (const root of [this.#workspaceDir, this.#entryContextDir]) {
        if (pathContains(root, file)) {
          return `/${upath.relative(root, file)}`;
        }
      }
    }
    this.#mounts.set(pkgName, pkgDir);
    return `/themes/node_modules/${pkgName}/${upath.relative(pkgDir, file)}`;
  }

  /**
   * Map a requested URL pathname under `/themes/node_modules/` back to a file
   * of a registered mount.
   */
  resolveMountedFile(pathname: string): string | undefined {
    const prefix = '/themes/node_modules/';
    if (!pathname.startsWith(prefix)) {
      return undefined;
    }
    const rest = pathname.slice(prefix.length);
    const matched = rest.match(/^(@[^\/]+\/[^\/]+|[^@\/][^\/]*)\/(.+)$/v);
    if (!matched) {
      return undefined;
    }
    const [, pkgName, subpath] = matched;
    const pkgDir = this.#mounts.get(pkgName);
    if (!pkgDir) {
      return undefined;
    }
    const file = upath.join(pkgDir, upath.normalize(subpath));
    if (!pathContains(pkgDir, file) || !isFileSync(file)) {
      return undefined;
    }
    return file;
  }
}

export interface PostcssConfig {
  plugins: postcss.AcceptedPlugin[];
  options: postcss.ProcessOptions;
  file?: string;
}

const postcssConfigCache = new Map<
  string,
  Promise<PostcssConfig | undefined>
>();

const warnedExternalMapOptions = new WeakSet<object>();

function coerceInlineSourceMap(
  options: postcss.ProcessOptions,
  warnKey: object,
): postcss.ProcessOptions {
  const { map } = options;
  if (!map) {
    return options;
  }
  if (
    typeof map === 'object' &&
    map.inline === false &&
    !warnedExternalMapOptions.has(warnKey)
  ) {
    warnedExternalMapOptions.add(warnKey);
    Logger.logWarn(
      'The PostCSS source map option `inline: false` is not supported; the source map is inlined into the processed CSS instead.',
    );
  }
  return {
    ...options,
    map: { ...(typeof map === 'object' ? map : {}), inline: true },
  };
}

export function loadPostcssConfig(
  searchDir: string,
): Promise<PostcssConfig | undefined> {
  const dir = upath.normalize(searchDir);
  let loading = postcssConfigCache.get(dir);
  if (!loading) {
    loading = (async (): Promise<PostcssConfig | undefined> => {
      try {
        const config = await postcssrc({ cwd: dir }, dir);
        Logger.debug('css > postcss config %s', config.file);
        return {
          ...config,
          options: coerceInlineSourceMap(config.options, config),
          file: upath.normalize(config.file),
        };
      } catch (error) {
        const { message } = toError(error);
        if (!message.startsWith('No PostCSS Config found')) {
          throw new DetailError('Failed to load the PostCSS config', message);
        }
      }
    })();
    postcssConfigCache.set(dir, loading);
  }
  return loading;
}

export function clearPostcssConfigCache(): void {
  postcssConfigCache.clear();
}

/**
 * Resolve the `postcss` option in the same way as Vite: an object is used as
 * the inline PostCSS config without searching for a config file, and a string
 * specifies the directory to search for the config file from. Temporary
 * server roots have no directory to search, so no config is loaded.
 */
export async function resolvePostcssConfig({
  postcss: postcssOption,
}: Pick<ResolvedTaskConfig, 'postcss'>): Promise<PostcssConfig | undefined> {
  if (typeof postcssOption === 'object') {
    const { plugins = [], ...options } = postcssOption;
    return { plugins, options: coerceInlineSourceMap(options, postcssOption) };
  }
  const loaded =
    typeof postcssOption === 'string'
      ? await loadPostcssConfig(postcssOption)
      : undefined;
  return loaded;
}

function processCss({
  code,
  file,
  postcssConfig,
  plugins = [],
}: {
  code: string;
  file: string;
  postcssConfig: PostcssConfig | undefined;
  plugins?: postcss.AcceptedPlugin[];
}): Promise<postcss.Result> {
  return postcss([...(postcssConfig?.plugins ?? []), ...plugins]).process(
    code,
    { ...postcssConfig?.options, from: file, to: file },
  );
}

interface CssImportRef {
  atRule: postcss.AtRule;
  specifier: string;
  /** The nodes following the URL, such as `layer` and media queries */
  conditions: valueParser.Node[];
  setSpecifier: (value: string) => void;
}

function collectImportRules(
  root: postcss.Root | postcss.Document,
): CssImportRef[] {
  const refs: CssImportRef[] = [];
  root.walkAtRules((atRule) => {
    if (atRule.name.toLowerCase() !== 'import') {
      return;
    }
    const params = valueParser(atRule.params);
    const [node, ...conditions] = params.nodes;
    let urlNode: valueParser.Node | undefined;
    if (node?.type === 'string') {
      urlNode = node;
    } else if (
      node?.type === 'function' &&
      node.value.toLowerCase() === 'url'
    ) {
      const inner = node.nodes[0];
      if (inner && (inner.type === 'string' || inner.type === 'word')) {
        urlNode = inner;
      }
    }
    if (!urlNode) {
      return;
    }
    const target = urlNode;
    refs.push({
      atRule,
      specifier: target.value,
      conditions,
      setSpecifier: (value) => {
        target.value = value;
        atRule.params = valueParser.stringify(params.nodes);
      },
    });
  });
  return refs;
}

/**
 * Rewrite npm-style bare specifiers in `@import` rules into relative URLs
 * that work on the server URL space. Specifiers that resolve as relative
 * files keep the standard CSS semantics and are left untouched. The plugins
 * of the project's PostCSS config run before the rewriting, so that the
 * `@import` rules they emit are rewritten as well.
 */
export function collectCssImportSpecifiers(code: string): string[] {
  let root: postcss.Root;
  try {
    root = postcss.parse(code);
  } catch (error) {
    Logger.debug('Failed to parse CSS', error);
    return [];
  }
  return collectImportRules(root).map(({ specifier }) => specifier);
}

export async function transformCssImports({
  code,
  importer,
  importerUrlPath,
  resolver,
  postcssConfig,
}: {
  code: string;
  importer: string;
  importerUrlPath: string;
  resolver: ThemeCssResolver;
  postcssConfig?: PostcssConfig | undefined;
}): Promise<{ code: string; modified: boolean; errors: Error[] }> {
  const errors: Error[] = [];
  let modified = false;
  const rewriteImports: postcss.Plugin = {
    postcssPlugin: 'vivliostyle:rewrite-css-imports',
    OnceExit(root) {
      for (const ref of collectImportRules(root)) {
        const { specifier } = ref;
        if (!specifier || isValidUri(specifier) || specifier.startsWith('/')) {
          continue;
        }
        // Prefer the standard CSS semantics: a specifier pointing to an
        // existing .css file relative to the importing stylesheet is kept as is
        if (resolveLocalImport(specifier, importer)) {
          continue;
        }
        if (!parseBareImportSpecifier(specifier)) {
          continue;
        }
        try {
          const resolution = resolver.resolveBareImport(specifier, importer);
          const targetUrlPath = resolver.urlPathOf(resolution);
          ref.setSpecifier(
            upath.relative(upath.dirname(importerUrlPath), targetUrlPath),
          );
          modified = true;
        } catch (error) {
          errors.push(toError(error));
        }
      }
    },
  };

  let result: postcss.Result;
  try {
    result = await processCss({
      code,
      file: importer,
      postcssConfig,
      plugins: [rewriteImports],
    });
  } catch (error) {
    return { code, modified: false, errors: [toError(error)] };
  }
  for (const warning of result.warnings()) {
    Logger.logWarn(warning.toString());
  }
  const processed = (postcssConfig?.plugins.length ?? 0) > 0;
  return { code: modified || processed ? result.css : code, modified, errors };
}

async function walkCssImports({
  entryFiles,
  postcssConfig,
  resolveBareImport,
}: {
  entryFiles: string[];
  postcssConfig?: PostcssConfig | undefined;
  resolveBareImport: (
    parsed: BareImportSpecifier,
    specifier: string,
    importer: string,
  ) => string | undefined;
}): Promise<{
  visited: Set<string>;
  dependencies: Set<string>;
  errors: Error[];
}> {
  const visited = new Set<string>();
  const dependencies = new Set<string>();
  const errors: Error[] = [];
  const queue = entryFiles.map((file) => upath.normalize(file));
  let file: string | undefined;
  while ((file = queue.shift()) !== undefined) {
    if (visited.has(file) || !fs.existsSync(file)) {
      continue;
    }
    visited.add(file);
    if (!file.endsWith('.css')) {
      continue;
    }
    let result: postcss.Result;
    try {
      result = await processCss({
        code: fs.readFileSync(file, 'utf8'),
        file,
        postcssConfig,
      });
    } catch (error) {
      errors.push(toError(error));
      continue;
    }
    // Plugins report the extra files they read, which also need watching
    for (const message of result.messages) {
      if (message.type === 'dependency' && typeof message.file === 'string') {
        dependencies.add(upath.normalize(message.file));
      }
    }
    for (const ref of collectImportRules(result.root)) {
      const { specifier } = ref;
      if (!specifier || isValidUri(specifier) || specifier.startsWith('/')) {
        continue;
      }
      const relFile = resolveLocalImport(specifier, file);
      if (relFile) {
        queue.push(upath.normalize(relFile));
        continue;
      }
      const parsed = parseBareImportSpecifier(specifier);
      if (!parsed) {
        continue;
      }
      try {
        const resolved = resolveBareImport(parsed, specifier, file);
        if (resolved) {
          queue.push(upath.normalize(resolved));
        }
      } catch (error) {
        errors.push(toError(error));
      }
    }
  }
  return { visited, dependencies, errors };
}

export async function scanCssDependencies({
  entryFiles,
  resolver,
  postcssConfig,
}: {
  entryFiles: string[];
  resolver: ThemeCssResolver;
  postcssConfig?: PostcssConfig | undefined;
}): Promise<{ files: string[]; errors: Error[] }> {
  const { visited, dependencies, errors } = await walkCssImports({
    entryFiles,
    postcssConfig,
    resolveBareImport: (_parsed, specifier, importer) =>
      resolver.resolveBareImport(specifier, importer).file,
  });
  return { files: [...new Set([...visited, ...dependencies])], errors };
}

/**
 * Discover the theme packages referred from `@import` rules that need to be
 * installed into the themes directory, before running the installation. Only
 * the stylesheets readable at this point are scanned: the CSS files and the
 * local packages configured as themes, and the files they import. Packages
 * fetched from the npm registry are not traversed. Packages already
 * resolvable from the project are omitted, unless the import requests a
 * version that the resolved package does not satisfy.
 */
export async function collectCssPackageImports({
  themeIndexes,
  postcssConfig,
}: {
  themeIndexes: Set<ParsedTheme>;
  postcssConfig?: PostcssConfig | undefined;
}): Promise<Map<string, string>> {
  const entryFiles: string[] = [];
  const localPackageDirs = new Map<string, string>();
  const configuredSpecifiers = new Map<string, string>();
  const resolvePackageFile = (
    pkgDir: string,
    subpath: string | undefined,
  ): string | undefined => {
    try {
      return subpath
        ? resolvePackageCssSubpath(pkgDir, subpath)
        : resolvePackageCssEntry(pkgDir);
    } catch (error) {
      // The resolution failure is reported by the scan after the installation
      Logger.debug('css > skipped scanning a theme import %o', error);
    }
  };
  for (const theme of themeIndexes) {
    if (theme.type === 'file') {
      entryFiles.push(theme.source);
      continue;
    }
    if (theme.type !== 'package') {
      continue;
    }
    configuredSpecifiers.set(theme.name, theme.specifier);
    if (theme.registry) {
      continue;
    }
    // Scan local packages at their source locations, which are available
    // regardless of the installation state
    localPackageDirs.set(theme.name, theme.specifier);
    for (const locator of theme.importPath
      ? [theme.importPath].flat()
      : [undefined]) {
      const entry = resolvePackageFile(theme.specifier, locator);
      if (entry) {
        entryFiles.push(entry);
      }
    }
  }

  const discovered = new Map<string, string>();
  const discoveredVersions = new Map<string, string>();
  await walkCssImports({
    entryFiles,
    postcssConfig,
    resolveBareImport: (
      { pkgName, version, subpath },
      _specifier,
      importer,
    ) => {
      const localPackageDir = localPackageDirs.get(pkgName);
      if (localPackageDir) {
        if (version) {
          Logger.logWarn(
            `The requested version ${pkgName}@${version} is ignored because the theme is configured as a local package: ${localPackageDir}`,
          );
        }
        return resolvePackageFile(
          localPackageDir,
          subpath ? stripUrlQuery(subpath) : undefined,
        );
      }
      const configured = configuredSpecifiers.get(pkgName);
      if (configured !== undefined) {
        if (version && configured !== `${pkgName}@${version}`) {
          Logger.logWarn(
            `The requested version ${pkgName}@${version} conflicts with the configured theme ${configured}. The configured theme takes precedence.`,
          );
        }
        return;
      }
      const ownPackageDir = findOwnPackageDir(pkgName, upath.dirname(importer));
      if (ownPackageDir) {
        return resolvePackageFile(
          ownPackageDir,
          subpath ? stripUrlQuery(subpath) : undefined,
        );
      }
      const projectPackageDir = findPackageDir(
        pkgName,
        upath.dirname(importer),
      );
      if (projectPackageDir) {
        if (!version) {
          return;
        }
        const installed = readPackageJson(
          upath.join(projectPackageDir, 'package.json'),
        ).version;
        if (
          installed &&
          semverValidRange(version) &&
          semverSatisfies(installed, version, { includePrerelease: true })
        ) {
          return;
        }
      }
      const existing = discoveredVersions.get(pkgName);
      if (!version || existing === version) {
        discovered.set(pkgName, discovered.get(pkgName) ?? pkgName);
        return;
      }
      if (existing === undefined) {
        discovered.set(pkgName, `${pkgName}@${version}`);
        discoveredVersions.set(pkgName, version);
        return;
      }
      const compatible =
        semverValidRange(existing) &&
        semverValidRange(version) &&
        semverIntersects(existing, version, { includePrerelease: true });
      if (!compatible) {
        Logger.logWarn(
          `The theme package ${pkgName} is imported with conflicting versions: ${pkgName}@${existing}, ${pkgName}@${version}. Using ${pkgName}@${existing}.`,
        );
      }
    },
  });
  return discovered;
}

/**
 * File themes are read from their source locations rather than the workspace
 * copies: the build-time validation runs before `copyAssets` places sibling
 * files next to the workspace copy, and the dev server watches the files the
 * author edits.
 */
export function collectThemeCssEntryFiles(themeIndexes: Set<ParsedTheme>): {
  files: string[];
  errors: Error[];
} {
  const files: string[] = [];
  const errors: Error[] = [];
  for (const theme of themeIndexes) {
    if (theme.type === 'file') {
      files.push(theme.source);
      continue;
    }
    if (theme.type !== 'package' || !fs.existsSync(theme.location)) {
      continue;
    }
    if (theme.importPath) {
      for (const locator of [theme.importPath].flat()) {
        try {
          files.push(resolvePackageCssSubpath(theme.location, locator));
        } catch (error) {
          errors.push(
            new Error(
              `Could not find a style path ${locator} for the theme: ${theme.name}.`,
              { cause: error },
            ),
          );
        }
      }
    } else {
      try {
        files.push(resolvePackageCssEntry(theme.location));
      } catch (error) {
        errors.push(toError(error));
      }
    }
  }
  return { files, errors };
}

/**
 * Throws when an import of the configured themes cannot be resolved, so that
 * builds fail fast instead of generating outputs referring to missing
 * stylesheets.
 */
export async function validateThemeCssDependencies(
  config: Pick<
    ResolvedTaskConfig,
    | 'entryContextDir'
    | 'workspaceDir'
    | 'themesDir'
    | 'themeIndexes'
    | 'postcss'
  >,
): Promise<void> {
  const resolver = new ThemeCssResolver(config);
  const entries = collectThemeCssEntryFiles(config.themeIndexes);
  const { errors } = await scanCssDependencies({
    entryFiles: entries.files,
    resolver,
    postcssConfig: await resolvePostcssConfig(config),
  });
  const allErrors = [...entries.errors, ...errors];
  if (allErrors.length === 1) {
    throw allErrors[0];
  }
  if (allErrors.length > 0) {
    throw new DetailError(
      'Failed to resolve the CSS imports of the configured themes',
      allErrors.map((error) => getFormattedError(error)).join('\n\n'),
    );
  }
}

/**
 * Properties that determine the page size, in addition to custom properties
 * that their values may refer to.
 */
const PAGE_SIZE_PROPERTIES = new Set([
  'size',
  'page-orientation',
  'marks',
  'bleed',
  'crop-offset',
  'crop-marks-line-color',
]);

/**
 * Properties that determine the page that a document uses and the page
 * progression. The font and the line height of the root element are the base of
 * the relative units in the page size, such as `em`, `ch` and `rlh`.
 */
const PAGE_SELECTION_PROPERTIES = new Set([
  'page',
  'writing-mode',
  'direction',
  'font',
  'font-family',
  'font-size',
  'line-height',
]);

const GROUPING_AT_RULES = new Set([
  'media',
  'supports',
  'layer',
  'container',
  'scope',
]);

function isPageSizeDeclaration(
  { prop, value }: postcss.Declaration,
  properties: Set<string>,
): boolean {
  if (prop.startsWith('--')) {
    // A URL is useless for the page size, and would be resolved against
    // another base URL after being moved from the stylesheet
    return !/url\(/iv.test(value);
  }
  return properties.has(prop.toLowerCase().replace(/^-(?:epub|webkit)-/v, ''));
}

/**
 * Remove the rules invalidated by a stray semicolon, such as `b {}` in
 * `a {}; b {}`, along with the semicolon. The semicolon would invalidate
 * another rule if the next rule was removed by the extraction. Inside blocks,
 * this follows the parser of Vivliostyle.js, not the CSS specification, so that
 * the cover page matches the other pages.
 */
function removeInvalidatedRules(
  container: postcss.Root | postcss.Rule | postcss.AtRule,
): void {
  // Extra semicolons are allowed between the leading declarations of a rule
  let leading = container.type === 'rule';
  let invalid = false;
  container.each((node) => {
    invalid ||= !!node.raws.before?.includes(';');
    if (node.type === 'comment') {
      return;
    }
    if (node.type === 'decl' && leading) {
      invalid = false;
      return;
    }
    leading = false;
    // Everything up to the end of the next block is invalidated
    const hasBlock = node.type !== 'decl' && !!node.nodes;
    const semicolon = node.type === 'rule' && !!node.raws.ownSemicolon;
    if (invalid) {
      node.remove();
    } else if (hasBlock) {
      removeInvalidatedRules(node);
    }
    if (hasBlock) {
      invalid = semicolon;
    }
    if (node.type === 'rule') {
      delete node.raws.ownSemicolon;
    }
  });
}

function parseStylesheet(css: string): postcss.Root {
  const root = postcss.parse(css);
  removeInvalidatedRules(root);
  return root;
}

/**
 * Remove everything but the declarations related to the page size. Values are
 * not computed: selectors, conditions and the order of the cascade layers are
 * kept so that the cascade is resolved by the browser.
 *
 * @returns Whether any declaration is left in the container
 */
function pickPageSizeDeclarations(
  container: postcss.Root | postcss.Rule | postcss.AtRule,
  /** Properties to keep, or undefined outside of style rules and `@page` */
  properties?: Set<string>,
): boolean {
  const inPage = properties === PAGE_SIZE_PROPERTIES;
  container.each((node) => {
    let keep = false;
    if (node.type === 'decl') {
      keep = !!properties && isPageSizeDeclaration(node, properties);
    } else if (node.type === 'rule' && !inPage) {
      keep = pickPageSizeDeclarations(node, PAGE_SELECTION_PROPERTIES);
    } else if (node.type === 'atrule' && !inPage) {
      const name = node.name.toLowerCase();
      // PostCSS parses `@page:first` as an at-rule named `page:first`
      if (name === 'page' || name.startsWith('page:')) {
        keep = pickPageSizeDeclarations(node, PAGE_SIZE_PROPERTIES);
      } else if (GROUPING_AT_RULES.has(name)) {
        keep = pickPageSizeDeclarations(node, properties);
        if (!keep && name === 'layer' && node.params) {
          // The first occurrence of a layer name determines the layer order
          node.replaceWith(postcss.atRule({ name, params: node.params }));
          return;
        }
      }
    }
    if (!keep) {
      node.remove();
    }
  });
  // Terminate the last statement, which may be an at-rule without a block
  container.raws.semicolon = true;
  return !!container.nodes?.length;
}

/**
 * Wrap the contents of an imported stylesheet in the at-rules equivalent to
 * the conditions of the `@import` rule.
 */
function wrapInImportConditions(
  nodes: postcss.ChildNode[],
  conditions: valueParser.Node[],
): postcss.ChildNode[] {
  const rest = conditions.filter(({ type }) => type !== 'comment');
  const take = (name: string): string | undefined => {
    while (rest[0]?.type === 'space') {
      rest.shift();
    }
    const [node] = rest;
    if (
      (node?.type !== 'word' && node?.type !== 'function') ||
      node.value.toLowerCase() !== name
    ) {
      return undefined;
    }
    rest.shift();
    return node.type === 'function' ? valueParser.stringify(node.nodes) : '';
  };
  const layer = take('layer');
  const supports = take('supports');
  const media = valueParser.stringify(rest).trim();

  let wrapped = nodes;
  if (layer !== undefined) {
    wrapped = [
      postcss.atRule({ name: 'layer', params: layer, nodes: wrapped }),
    ];
  }
  if (supports) {
    wrapped = [
      postcss.atRule({
        name: 'supports',
        params: `(${supports})`,
        nodes: wrapped,
      }),
    ];
  }
  if (media) {
    wrapped = [
      postcss.atRule({ name: 'media', params: media, nodes: wrapped }),
    ];
  }
  return wrapped;
}

/**
 * Collect the namespace prefixes, which selectors may refer to. They have to be
 * declared before any other rules. The default namespace is left out, because
 * it would also apply to the other stylesheets.
 */
function collectNamespacePrefixes(
  root: postcss.Root,
  namespaces: Set<string>,
): void {
  root.each((node) => {
    if (
      node.type === 'atrule' &&
      node.name.toLowerCase() === 'namespace' &&
      !/^(?:url\(|["'])/iv.test(node.params)
    ) {
      namespaces.add(node.params);
    }
  });
}

/**
 * Replace `@import` rules with the contents of the stylesheets. An import
 * without contents is also replaced, because it still declares its layer.
 */
async function inlineImports(
  root: postcss.Root,
  load: (specifier: string) => Promise<postcss.ChildNode[]>,
): Promise<void> {
  for (const { atRule, specifier, conditions } of collectImportRules(root)) {
    if (atRule.parent === root) {
      atRule.replaceWith(
        wrapInImportConditions(await load(specifier), conditions),
      );
    }
  }
}

async function extractPageSizeFromFile({
  file,
  resolver,
  postcssConfig,
  namespaces,
  importers = [],
}: {
  file: string;
  resolver: ThemeCssResolver;
  postcssConfig: PostcssConfig | undefined;
  namespaces: Set<string>;
  importers?: string[];
}): Promise<postcss.Root> {
  const { css } = await processCss({
    code: fs.readFileSync(file, 'utf8'),
    file,
    postcssConfig,
  });
  const root = parseStylesheet(css);
  const ancestors = [...importers, file];
  await inlineImports(root, async (specifier) => {
    if (isValidUri(specifier) || specifier.startsWith('/')) {
      return [];
    }
    try {
      const imported = upath.normalize(
        resolveLocalImport(specifier, file) ??
          resolver.resolveBareImport(specifier, file).file,
      );
      if (!imported.endsWith('.css') || ancestors.includes(imported)) {
        return [];
      }
      const { nodes } = await extractPageSizeFromFile({
        file: imported,
        resolver,
        postcssConfig,
        namespaces,
        importers: ancestors,
      });
      return nodes;
    } catch (error) {
      // The failure is reported by the scan of the theme dependencies
      Logger.debug('css > skipped importing %s %o', specifier, error);
      return [];
    }
  });
  collectNamespacePrefixes(root, namespaces);
  pickPageSizeDeclarations(root);
  return root;
}

const THEME_FETCH_TIMEOUT = 10_000;

type RemoteThemeOptions = Pick<
  ResolvedTaskConfig,
  'proxy' | 'ignoreHttpsErrors'
>;

const remoteThemeCache = new Map<string, Promise<postcss.Root | undefined>>();

/** Load a theme from a URL. A failure is also cached, and reported only once. */
function loadRemoteTheme(
  url: string,
  { proxy, ignoreHttpsErrors }: RemoteThemeOptions,
): Promise<postcss.Root | undefined> {
  let loading = remoteThemeCache.get(url);
  if (!loading) {
    loading = (async (): Promise<postcss.Root | undefined> => {
      const fetch = createFetch({
        proxyServer: proxy?.server,
        proxyBypass: proxy?.bypass,
        proxyUser: proxy?.username,
        proxyPass: proxy?.password,
        acceptInsecureCerts: ignoreHttpsErrors,
      });
      try {
        const response = await fetch(url, {
          signal: AbortSignal.timeout(THEME_FETCH_TIMEOUT),
        });
        return parseStylesheet(await response.text());
      } catch (error) {
        Logger.logWarn(
          `Could not load the theme to get the page size of the cover page: ${url}\n${toError(error).message}`,
        );
      }
    })();
    remoteThemeCache.set(url, loading);
  }
  return loading;
}

export function clearRemoteThemeCache(): void {
  remoteThemeCache.clear();
}

async function extractPageSizeFromUrl(
  { location }: UriTheme,
  { namespaces, ...options }: RemoteThemeOptions & { namespaces: Set<string> },
): Promise<postcss.Root | undefined> {
  const root = (await loadRemoteTheme(location, options))?.clone();
  if (root) {
    collectNamespacePrefixes(root, namespaces);
    await inlineImports(root, () => Promise.resolve([]));
    pickPageSizeDeclarations(root);
  }
  return root;
}

/**
 * Extract the declarations that determine the page size and the page
 * progression from themes, including the stylesheets they import. Stylesheets
 * imported from a URL are ignored.
 *
 * The result can be embedded in a `<style>` element, because PostCSS escapes
 * `</style` in its output.
 */
export async function extractThemePageSizeCss({
  themes,
  ...config
}: Pick<
  ResolvedTaskConfig,
  | 'entryContextDir'
  | 'workspaceDir'
  | 'themesDir'
  | 'postcss'
  | 'proxy'
  | 'ignoreHttpsErrors'
> & {
  themes: ParsedTheme[];
}): Promise<string> {
  const resolver = new ThemeCssResolver(config);
  let postcssConfig: PostcssConfig | undefined;
  try {
    postcssConfig = await resolvePostcssConfig(config);
  } catch (error) {
    // A broken PostCSS config is reported by the scan of the theme dependencies
    Logger.debug('css > skipped loading the PostCSS config %o', error);
  }
  const namespaces = new Set<string>();
  const extracted: postcss.Root[] = [];
  for (const theme of themes) {
    const roots: (postcss.Root | undefined)[] = [];
    if (theme.type === 'uri') {
      roots.push(
        await extractPageSizeFromUrl(theme, {
          proxy: config.proxy,
          ignoreHttpsErrors: config.ignoreHttpsErrors,
          namespaces,
        }),
      );
    } else {
      for (const file of collectThemeCssEntryFiles(new Set([theme])).files) {
        try {
          roots.push(
            await extractPageSizeFromFile({
              file,
              resolver,
              postcssConfig,
              namespaces,
            }),
          );
        } catch (error) {
          Logger.debug('css > skipped extracting from %s %o', file, error);
        }
      }
    }
    extracted.push(
      ...roots.filter((root): root is postcss.Root => !!root?.nodes.length),
    );
  }
  if (extracted.length === 0) {
    return '';
  }
  const prelude = postcss.root({
    nodes: [...namespaces].map((params) =>
      postcss.atRule({ name: 'namespace', params }),
    ),
    raws: { semicolon: true },
  });
  return [prelude, ...extracted]
    .map((root) => {
      root.cleanRaws();
      return root.toString();
    })
    .join('\n')
    .trim();
}
