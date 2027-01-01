import fs from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import upath from 'upath';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';

import {
  type ParsedTheme,
  UseTemporaryServerRoot,
} from '../src/config/resolve.js';
import { Logger } from '../src/logger.js';
import {
  clearPostcssConfigCache,
  clearRemoteThemeCache,
  collectCssPackageImports,
  extractThemePageSizeCss,
  loadPostcssConfig,
  parseBareImportSpecifier,
  resolveLocalStyleFile,
  resolvePackageCssEntry,
  resolvePackageCssSubpath,
  resolvePostcssConfig,
  scanCssDependencies,
  ThemeCssResolver,
  transformCssImports,
  validateThemeCssDependencies,
} from '../src/processor/css.js';

let projectDir: string;

beforeEach(async () => {
  projectDir = upath.normalize(await mkdtemp(join(tmpdir(), 'vs-css-test-')));
});

afterEach(async () => {
  clearPostcssConfigCache();
  clearRemoteThemeCache();
  await rm(projectDir, { recursive: true, force: true });
});

function writeFiles(files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    const file = upath.join(projectDir, rel);
    fs.mkdirSync(upath.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}

function abs(rel: string): string {
  return upath.join(projectDir, rel);
}

function createResolver(
  overrides: Partial<ConstructorParameters<typeof ThemeCssResolver>[0]> = {},
): ThemeCssResolver {
  return new ThemeCssResolver({
    entryContextDir: projectDir,
    workspaceDir: abs('.vivliostyle'),
    themesDir: abs('.vivliostyle/themes'),
    ...overrides,
  });
}

describe('parseBareImportSpecifier', () => {
  it('parses bare specifiers', () => {
    expect(parseBareImportSpecifier('foo')).toEqual({
      pkgName: 'foo',
      subpath: '',
    });
    expect(parseBareImportSpecifier('foo/theme.css')).toEqual({
      pkgName: 'foo',
      subpath: 'theme.css',
    });
    expect(parseBareImportSpecifier('@scope/pkg')).toEqual({
      pkgName: '@scope/pkg',
      subpath: '',
    });
    expect(parseBareImportSpecifier('@scope/pkg/css/partial/foo.css')).toEqual({
      pkgName: '@scope/pkg',
      subpath: 'css/partial/foo.css',
    });
  });

  it('parses version specifiers', () => {
    expect(parseBareImportSpecifier('foo@^1.0.0')).toEqual({
      pkgName: 'foo',
      version: '^1.0.0',
      subpath: '',
    });
    expect(parseBareImportSpecifier('foo@1.2.3/theme.css')).toEqual({
      pkgName: 'foo',
      version: '1.2.3',
      subpath: 'theme.css',
    });
    expect(
      parseBareImportSpecifier('@vivliostyle/theme-base@^3.0.0/theme-all.css'),
    ).toEqual({
      pkgName: '@vivliostyle/theme-base',
      version: '^3.0.0',
      subpath: 'theme-all.css',
    });
    expect(parseBareImportSpecifier('@scope/pkg@latest')).toEqual({
      pkgName: '@scope/pkg',
      version: 'latest',
      subpath: '',
    });
    expect(parseBareImportSpecifier('foo@')).toBeUndefined();
  });

  it('keeps the CSS URL semantics for relative and absolute specifiers', () => {
    expect(parseBareImportSpecifier('./local.css')).toBeUndefined();
    expect(parseBareImportSpecifier('../local.css')).toBeUndefined();
    expect(parseBareImportSpecifier('/abs.css')).toBeUndefined();
    expect(
      parseBareImportSpecifier('https://example.com/a.css'),
    ).toBeUndefined();
    expect(parseBareImportSpecifier('data:text/css,body{}')).toBeUndefined();
    expect(parseBareImportSpecifier('@scope')).toBeUndefined();
    expect(parseBareImportSpecifier('')).toBeUndefined();
  });
});

describe('resolveLocalStyleFile', () => {
  it('resolves only existing .css files', () => {
    writeFiles({
      'a.css': '',
      'b.txt': '',
      'dir.css/inner.css': '',
    });
    expect(resolveLocalStyleFile('a.css', projectDir)).toBe(abs('a.css'));
    expect(resolveLocalStyleFile('./a.css', projectDir)).toBe(abs('a.css'));
    expect(resolveLocalStyleFile('b.txt', projectDir)).toBeUndefined();
    expect(resolveLocalStyleFile('missing.css', projectDir)).toBeUndefined();
    expect(resolveLocalStyleFile('dir.css', projectDir)).toBeUndefined();
  });
});

describe('resolvePackageCssEntry', () => {
  it('prefers vivliostyle.theme.style over other fields', () => {
    writeFiles({
      'pkg/package.json': JSON.stringify({
        name: 'pkg',
        main: 'index.js',
        style: 'style.css',
        exports: { '.': './exported.css' },
        vivliostyle: { theme: { style: 'theme.css' } },
      }),
      'pkg/theme.css': '',
      'pkg/style.css': '',
      'pkg/exported.css': '',
      'pkg/index.js': '',
    });
    expect(resolvePackageCssEntry(abs('pkg'))).toBe(abs('pkg/theme.css'));
  });

  it('prefers the style field over the exports field', () => {
    writeFiles({
      'pkg/package.json': JSON.stringify({
        name: 'pkg',
        style: 'style.css',
        exports: { '.': './exported.css' },
      }),
      'pkg/style.css': '',
      'pkg/exported.css': '',
    });
    expect(resolvePackageCssEntry(abs('pkg'))).toBe(abs('pkg/style.css'));
  });

  it('resolves the root subpath of the exports field with the style condition', () => {
    writeFiles({
      'pkg/package.json': JSON.stringify({
        name: 'pkg',
        exports: {
          '.': { style: './dist/theme.css', default: './dist/index.js' },
        },
      }),
      'pkg/dist/theme.css': '',
      'pkg/dist/index.js': '',
    });
    expect(resolvePackageCssEntry(abs('pkg'))).toBe(abs('pkg/dist/theme.css'));
  });

  it('resolves a string form exports field', () => {
    writeFiles({
      'pkg/package.json': JSON.stringify({
        name: 'pkg',
        exports: './theme.css',
      }),
      'pkg/theme.css': '',
    });
    expect(resolvePackageCssEntry(abs('pkg'))).toBe(abs('pkg/theme.css'));
  });

  it('ignores non-stylesheet exports results and falls back to the main field', () => {
    writeFiles({
      'pkg/package.json': JSON.stringify({
        name: 'pkg',
        main: 'theme.css',
        exports: { '.': './index.js' },
      }),
      'pkg/theme.css': '',
      'pkg/index.js': '',
    });
    expect(resolvePackageCssEntry(abs('pkg'))).toBe(abs('pkg/theme.css'));
  });

  it('rejects a package without any style entry', () => {
    writeFiles({
      'pkg/package.json': JSON.stringify({ name: 'invalid-pkg' }),
    });
    expect(() => resolvePackageCssEntry(abs('pkg'))).toThrow(
      'Could not find a style file for the theme: invalid-pkg',
    );
  });
});

describe('resolvePackageCssSubpath', () => {
  it('resolves a plain file path when the exports field is not declared', () => {
    writeFiles({
      'pkg/package.json': JSON.stringify({ name: 'pkg', main: 'theme.css' }),
      'pkg/theme.css': '',
      'pkg/css/partial/foo.css': '',
    });
    expect(resolvePackageCssSubpath(abs('pkg'), 'css/partial/foo.css')).toBe(
      abs('pkg/css/partial/foo.css'),
    );
  });

  it('resolves subpath patterns through the exports field', () => {
    writeFiles({
      'pkg/package.json': JSON.stringify({
        name: 'pkg',
        exports: {
          '.': { style: './dist/theme.css' },
          './partials/*.css': './dist/partials/*.css',
        },
      }),
      'pkg/dist/theme.css': '',
      'pkg/dist/partials/foo.css': '',
    });
    expect(resolvePackageCssSubpath(abs('pkg'), 'partials/foo.css')).toBe(
      abs('pkg/dist/partials/foo.css'),
    );
  });

  it('rejects subpaths not exported from the package', () => {
    writeFiles({
      'pkg/package.json': JSON.stringify({
        name: 'pkg',
        exports: { '.': { style: './dist/theme.css' } },
      }),
      'pkg/dist/theme.css': '',
    });
    expect(() =>
      resolvePackageCssSubpath(abs('pkg'), 'dist/theme.css'),
    ).toThrow('not exported from the package: pkg');
  });

  it('rejects subpaths escaping the package directory', () => {
    writeFiles({
      'pkg/package.json': JSON.stringify({ name: 'pkg' }),
      'secret.css': '',
    });
    expect(() => resolvePackageCssSubpath(abs('pkg'), '../secret.css')).toThrow(
      'escapes the package directory',
    );
  });
});

describe('transformCssImports', () => {
  it('rewrites bare imports resolved from the themes directory', async () => {
    writeFiles({
      '.vivliostyle/themes/node_modules/@vivliostyle/theme-a/package.json':
        JSON.stringify({
          name: '@vivliostyle/theme-a',
          main: 'theme.css',
          vivliostyle: { theme: { style: 'theme.css' } },
        }),
      '.vivliostyle/themes/node_modules/@vivliostyle/theme-a/theme.css': '',
      '.vivliostyle/style.css': '',
    });
    const result = await transformCssImports({
      code: "@import '@vivliostyle/theme-a';\nh1 { color: red; }",
      importer: abs('.vivliostyle/style.css'),
      importerUrlPath: '/style.css',
      resolver: createResolver(),
    });
    expect(result.errors).toEqual([]);
    expect(result.code).toBe(
      "@import 'themes/node_modules/@vivliostyle/theme-a/theme.css';\nh1 { color: red; }",
    );
  });

  it('rewrites versioned bare imports ignoring the version', async () => {
    writeFiles({
      '.vivliostyle/themes/node_modules/@vivliostyle/theme-a/package.json':
        JSON.stringify({
          name: '@vivliostyle/theme-a',
          version: '3.1.0',
          vivliostyle: { theme: { style: 'theme.css' } },
        }),
      '.vivliostyle/themes/node_modules/@vivliostyle/theme-a/theme.css': '',
      '.vivliostyle/themes/node_modules/@vivliostyle/theme-a/theme-all.css': '',
      '.vivliostyle/style.css': '',
    });
    const result = await transformCssImports({
      code: "@import '@vivliostyle/theme-a@^3.0.0/theme-all.css';",
      importer: abs('.vivliostyle/style.css'),
      importerUrlPath: '/style.css',
      resolver: createResolver(),
    });
    expect(result.errors).toEqual([]);
    expect(result.code).toBe(
      "@import 'themes/node_modules/@vivliostyle/theme-a/theme-all.css';",
    );
  });

  it('preserves import conditions and the url() notation', async () => {
    writeFiles({
      '.vivliostyle/themes/node_modules/theme-a/package.json': JSON.stringify({
        name: 'theme-a',
        main: 'theme.css',
      }),
      '.vivliostyle/themes/node_modules/theme-a/theme.css': '',
      '.vivliostyle/style.css': '',
    });
    const result = await transformCssImports({
      code: '@import url(theme-a) layer(base) screen;',
      importer: abs('.vivliostyle/style.css'),
      importerUrlPath: '/style.css',
      resolver: createResolver(),
    });
    expect(result.errors).toEqual([]);
    expect(result.code).toBe(
      '@import url(themes/node_modules/theme-a/theme.css) layer(base) screen;',
    );
  });

  it('keeps relative imports pointing to existing files untouched', async () => {
    writeFiles({
      '.vivliostyle/style.css': '',
      '.vivliostyle/css/base.css': '',
    });
    const code = "@import url(css/base.css);\n@import './css/base.css' print;";
    const result = await transformCssImports({
      code,
      importer: abs('.vivliostyle/style.css'),
      importerUrlPath: '/style.css',
      resolver: createResolver(),
    });
    expect(result.errors).toEqual([]);
    expect(result.modified).toBe(false);
    expect(result.code).toBe(code);
  });

  it('keeps absolute URLs and other schemes untouched', async () => {
    const code = [
      "@import 'https://example.com/theme.css';",
      "@import '/root.css';",
      "@import 'data:text/css,body{}';",
    ].join('\n');
    const result = await transformCssImports({
      code,
      importer: abs('.vivliostyle/style.css'),
      importerUrlPath: '/style.css',
      resolver: createResolver(),
    });
    expect(result.errors).toEqual([]);
    expect(result.code).toBe(code);
  });

  it('mounts packages resolved from the project node_modules', async () => {
    writeFiles({
      'node_modules/theme-b/package.json': JSON.stringify({
        name: 'theme-b',
        main: 'theme.css',
      }),
      'node_modules/theme-b/theme.css': '',
      '.vivliostyle/style.css': '',
    });
    const resolver = createResolver();
    const result = await transformCssImports({
      code: "@import 'theme-b';",
      importer: abs('.vivliostyle/style.css'),
      importerUrlPath: '/style.css',
      resolver,
    });
    expect(result.errors).toEqual([]);
    expect(result.code).toBe(
      "@import 'themes/node_modules/theme-b/theme.css';",
    );
    expect(resolver.mounts.get('theme-b')).toBe(abs('node_modules/theme-b'));
    expect(
      resolver.resolveMountedFile('/themes/node_modules/theme-b/theme.css'),
    ).toBe(abs('node_modules/theme-b/theme.css'));
  });

  it('prefers packages in the themes directory over the project node_modules', async () => {
    writeFiles({
      '.vivliostyle/themes/node_modules/theme-b/package.json': JSON.stringify({
        name: 'theme-b',
        main: 'theme.css',
      }),
      '.vivliostyle/themes/node_modules/theme-b/theme.css': '',
      'node_modules/theme-b/package.json': JSON.stringify({
        name: 'theme-b',
        main: 'theme.css',
      }),
      'node_modules/theme-b/theme.css': '',
      '.vivliostyle/style.css': '',
    });
    const resolver = createResolver();
    const result = await transformCssImports({
      code: "@import 'theme-b';",
      importer: abs('.vivliostyle/style.css'),
      importerUrlPath: '/style.css',
      resolver,
    });
    expect(result.errors).toEqual([]);
    expect(result.code).toBe(
      "@import 'themes/node_modules/theme-b/theme.css';",
    );
    expect(resolver.mounts.size).toBe(0);
  });

  it('respects nested node_modules inside the themes directory', async () => {
    writeFiles({
      '.vivliostyle/themes/node_modules/theme-b/package.json': JSON.stringify({
        name: 'theme-b',
        main: 'theme.css',
      }),
      '.vivliostyle/themes/node_modules/theme-b/theme.css': '',
      '.vivliostyle/themes/node_modules/theme-b/node_modules/theme-c/package.json':
        JSON.stringify({ name: 'theme-c', main: 'index.css' }),
      '.vivliostyle/themes/node_modules/theme-b/node_modules/theme-c/index.css':
        '',
      '.vivliostyle/themes/node_modules/theme-c/package.json': JSON.stringify({
        name: 'theme-c',
        main: 'index.css',
      }),
      '.vivliostyle/themes/node_modules/theme-c/index.css': '',
    });
    const result = await transformCssImports({
      code: "@import 'theme-c';",
      importer: abs('.vivliostyle/themes/node_modules/theme-b/theme.css'),
      importerUrlPath: '/themes/node_modules/theme-b/theme.css',
      resolver: createResolver(),
    });
    expect(result.errors).toEqual([]);
    expect(result.code).toBe("@import 'node_modules/theme-c/index.css';");
  });

  it('does not let files without the .css extension shadow package names', async () => {
    writeFiles({
      '.vivliostyle/theme-b': '',
      '.vivliostyle/themes/node_modules/theme-b/package.json': JSON.stringify({
        name: 'theme-b',
        main: 'theme.css',
      }),
      '.vivliostyle/themes/node_modules/theme-b/theme.css': '',
      '.vivliostyle/style.css': '',
    });
    const result = await transformCssImports({
      code: "@import 'theme-b';",
      importer: abs('.vivliostyle/style.css'),
      importerUrlPath: '/style.css',
      resolver: createResolver(),
    });
    expect(result.errors).toEqual([]);
    expect(result.code).toBe(
      "@import 'themes/node_modules/theme-b/theme.css';",
    );
  });

  it('rewrites imports between mounted packages', async () => {
    writeFiles({
      'node_modules/theme-b/package.json': JSON.stringify({
        name: 'theme-b',
        main: 'theme.css',
      }),
      'node_modules/theme-b/theme.css': "@import 'theme-c';",
      'node_modules/theme-c/package.json': JSON.stringify({
        name: 'theme-c',
        main: 'index.css',
      }),
      'node_modules/theme-c/index.css': '',
    });
    const resolver = createResolver();
    const result = await transformCssImports({
      code: fs.readFileSync(abs('node_modules/theme-b/theme.css'), 'utf8'),
      importer: abs('node_modules/theme-b/theme.css'),
      importerUrlPath: '/themes/node_modules/theme-b/theme.css',
      resolver,
    });
    expect(result.errors).toEqual([]);
    expect(result.code).toBe("@import '../theme-c/index.css';");
    expect(resolver.mounts.get('theme-c')).toBe(abs('node_modules/theme-c'));
  });

  it('resolves imports referring to the package containing the importer', async () => {
    writeFiles({
      'package.json': JSON.stringify({
        name: '@scope/my-theme',
        main: 'theme.css',
        exports: { '.': './theme.css', './*': './css/*.css' },
      }),
      'theme.css': '',
      'css/footnote.css': '',
      'example.css': '',
    });
    const resolver = createResolver({ workspaceDir: projectDir });
    const result = await transformCssImports({
      code: "@import '@scope/my-theme';\n@import '@scope/my-theme/footnote';",
      importer: abs('example.css'),
      importerUrlPath: '/example.css',
      resolver,
    });
    expect(result.errors).toEqual([]);
    expect(result.code).toBe(
      "@import 'theme.css';\n@import 'css/footnote.css';",
    );
    expect(resolver.mounts.size).toBe(0);
  });

  it('resolves self-references from the workspace copy of a file theme', async () => {
    writeFiles({
      'package.json': JSON.stringify({ name: 'my-theme', main: 'theme.css' }),
      'theme.css': '',
      'example.css': '',
      '.vivliostyle/example.css': '',
    });
    const resolver = createResolver();
    const result = await transformCssImports({
      code: "@import 'my-theme';",
      importer: abs('.vivliostyle/example.css'),
      importerUrlPath: '/example.css',
      resolver,
    });
    expect(result.errors).toEqual([]);
    expect(result.code).toBe("@import 'theme.css';");
    expect(resolver.mounts.size).toBe(0);
  });

  it('resolves self-references from a workspace placed outside the package', async () => {
    writeFiles({
      'pkg/package.json': JSON.stringify({
        name: 'my-theme',
        main: 'theme.css',
      }),
      'pkg/theme.css': '',
      'pkg/example.css': '',
      'ws/example.css': '',
    });
    const resolver = createResolver({
      entryContextDir: abs('pkg'),
      workspaceDir: abs('ws'),
      themesDir: abs('ws/themes'),
    });
    const result = await transformCssImports({
      code: "@import 'my-theme';",
      importer: abs('ws/example.css'),
      importerUrlPath: '/example.css',
      resolver,
    });
    expect(result.errors).toEqual([]);
    expect(result.code).toBe("@import 'theme.css';");
    expect(resolver.mounts.size).toBe(0);
  });

  it('mounts self-referenced packages located outside the entry context', async () => {
    writeFiles({
      'package.json': JSON.stringify({ name: 'my-theme', main: 'theme.css' }),
      'theme.css': '',
      'example/style.css': '',
    });
    const resolver = createResolver({
      entryContextDir: abs('example'),
      workspaceDir: abs('example'),
      themesDir: abs('example/themes'),
    });
    const result = await transformCssImports({
      code: "@import 'my-theme';",
      importer: abs('example/style.css'),
      importerUrlPath: '/style.css',
      resolver,
    });
    expect(result.errors).toEqual([]);
    expect(result.code).toBe(
      "@import 'themes/node_modules/my-theme/theme.css';",
    );
    expect(resolver.mounts.get('my-theme')).toBe(projectDir);
  });

  it('limits self-references to the nearest package scope', async () => {
    writeFiles({
      'package.json': JSON.stringify({ name: 'my-theme', main: 'theme.css' }),
      'theme.css': '',
      'sub/package.json': JSON.stringify({ name: 'sub' }),
      'sub/style.css': '',
    });
    const result = await transformCssImports({
      code: "@import 'my-theme';",
      importer: abs('sub/style.css'),
      importerUrlPath: '/sub/style.css',
      resolver: createResolver({ workspaceDir: projectDir }),
    });
    expect(result.errors.map((e) => e.message)).toEqual([
      expect.stringContaining('Could not resolve the CSS import: my-theme'),
    ]);
  });

  it('prefers the themes directory over a self-reference', async () => {
    writeFiles({
      'package.json': JSON.stringify({ name: 'my-theme', main: 'theme.css' }),
      'theme.css': '',
      '.vivliostyle/themes/node_modules/my-theme/package.json': JSON.stringify({
        name: 'my-theme',
        main: 'theme.css',
      }),
      '.vivliostyle/themes/node_modules/my-theme/theme.css': '',
      'example.css': '',
    });
    const result = await transformCssImports({
      code: "@import 'my-theme';",
      importer: abs('example.css'),
      importerUrlPath: '/example.css',
      resolver: createResolver({ workspaceDir: projectDir }),
    });
    expect(result.errors).toEqual([]);
    expect(result.code).toBe(
      "@import '.vivliostyle/themes/node_modules/my-theme/theme.css';",
    );
  });

  it('reports unresolved bare imports without changing the code', async () => {
    writeFiles({
      '.vivliostyle/style.css': '',
    });
    const code = "@import 'missing-theme';";
    const result = await transformCssImports({
      code,
      importer: abs('.vivliostyle/style.css'),
      importerUrlPath: '/style.css',
      resolver: createResolver(),
    });
    expect(result.code).toBe(code);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].message).toMatch(
      'Could not resolve the CSS import: missing-theme',
    );
  });
});

describe('ThemeCssResolver.resolveMountedFile', () => {
  it('rejects paths traversing outside of the mounted package', async () => {
    writeFiles({
      'node_modules/theme-b/package.json': JSON.stringify({
        name: 'theme-b',
        main: 'theme.css',
      }),
      'node_modules/theme-b/theme.css': '',
      'node_modules/secret/index.css': '',
      '.vivliostyle/style.css': '',
    });
    const resolver = createResolver();
    await transformCssImports({
      code: "@import 'theme-b';",
      importer: abs('.vivliostyle/style.css'),
      importerUrlPath: '/style.css',
      resolver,
    });
    expect(
      resolver.resolveMountedFile(
        '/themes/node_modules/theme-b/../secret/index.css',
      ),
    ).toBeUndefined();
    expect(
      resolver.resolveMountedFile('/themes/node_modules/unknown/file.css'),
    ).toBeUndefined();
  });
});

describe('scanCssDependencies', () => {
  it('walks relative and bare imports and reports unresolved packages', async () => {
    writeFiles({
      '.vivliostyle/themes/node_modules/theme-a/package.json': JSON.stringify({
        name: 'theme-a',
        main: 'theme.css',
      }),
      '.vivliostyle/themes/node_modules/theme-a/theme.css':
        '@import url(css/base.css);',
      '.vivliostyle/themes/node_modules/theme-a/css/base.css': '',
      '.vivliostyle/style.css':
        "@import './local.css';\n@import 'theme-a';\n@import 'missing-theme';",
      '.vivliostyle/local.css': '',
    });
    const { files, errors } = await scanCssDependencies({
      entryFiles: [abs('.vivliostyle/style.css')],
      resolver: createResolver(),
    });
    expect(files).toEqual(
      expect.arrayContaining([
        abs('.vivliostyle/style.css'),
        abs('.vivliostyle/local.css'),
        abs('.vivliostyle/themes/node_modules/theme-a/theme.css'),
        abs('.vivliostyle/themes/node_modules/theme-a/css/base.css'),
      ]),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toMatch(
      'Could not resolve the CSS import: missing-theme',
    );
  });

  it('collects the files reported as dependencies by PostCSS plugins', async () => {
    writeFiles({
      '.vivliostyle/style.css': '',
      'src/input.txt': '',
      'postcss.config.cjs':
        "module.exports = { plugins: [require('./postcss-plugin.cjs')] };",
      'postcss-plugin.cjs': `
        const { dirname, join } = require('node:path');
        module.exports = {
          postcssPlugin: 'test-plugin',
          Once(root, { result }) {
            result.messages.push({
              type: 'dependency',
              plugin: 'test-plugin',
              file: join(dirname(result.opts.from), '..', 'src/input.txt'),
            });
          },
        };
      `,
    });
    const { files, errors } = await scanCssDependencies({
      entryFiles: [abs('.vivliostyle/style.css')],
      resolver: createResolver(),
      postcssConfig: await loadPostcssConfig(projectDir),
    });
    expect(errors).toEqual([]);
    expect(files).toContain(abs('src/input.txt'));
  });

  it('walks the import graph transformed by PostCSS plugins', async () => {
    writeFiles({
      '.vivliostyle/style.css': "@import 'virtual-styles';",
      'postcss.config.cjs':
        "module.exports = { plugins: [require('./postcss-plugin.cjs')] };",
      'postcss-plugin.cjs': `
        module.exports = {
          postcssPlugin: 'test-plugin',
          AtRule: {
            import: (rule) => {
              if (rule.params.includes('virtual-styles')) {
                rule.remove();
              }
            },
          },
        };
      `,
    });
    const { errors } = await scanCssDependencies({
      entryFiles: [abs('.vivliostyle/style.css')],
      resolver: createResolver(),
      postcssConfig: await loadPostcssConfig(projectDir),
    });
    expect(errors).toEqual([]);
  });
});

describe('collectCssPackageImports', () => {
  const fileTheme = (rel: string): ParsedTheme => ({
    type: 'file',
    name: upath.basename(rel),
    source: abs(rel),
    location: abs(upath.join('.vivliostyle', rel)),
  });

  it('discovers the imported packages with their versions', async () => {
    writeFiles({
      'style.css': "@import './base.css';",
      'base.css':
        "@import '@scope/pkg@^3.0.0/theme-all.css';\n@import 'other-pkg';",
    });
    const discovered = await collectCssPackageImports({
      themeIndexes: new Set([fileTheme('style.css')]),
    });
    expect(discovered).toEqual(
      new Map([
        ['@scope/pkg', '@scope/pkg@^3.0.0'],
        ['other-pkg', 'other-pkg'],
      ]),
    );
  });

  it('skips packages configured as themes', async () => {
    writeFiles({
      'style.css': "@import 'configured-pkg@^2.0.0/a.css';",
    });
    const discovered = await collectCssPackageImports({
      themeIndexes: new Set<ParsedTheme>([
        fileTheme('style.css'),
        {
          type: 'package',
          name: 'configured-pkg',
          specifier: 'configured-pkg@^1.0.0',
          location: abs('.vivliostyle/themes/node_modules/configured-pkg'),
          registry: true,
        },
      ]),
    });
    expect(discovered.size).toBe(0);
  });

  it('scans local package themes and follows their imports', async () => {
    writeFiles({
      'my-theme/package.json': JSON.stringify({
        name: 'my-theme',
        vivliostyle: { theme: { style: 'theme.css' } },
      }),
      'my-theme/theme.css': "@import 'remote-pkg@^2.0.0/theme.css';",
    });
    const discovered = await collectCssPackageImports({
      themeIndexes: new Set<ParsedTheme>([
        {
          type: 'package',
          name: 'my-theme',
          specifier: abs('my-theme'),
          location: abs('.vivliostyle/themes/node_modules/my-theme'),
          registry: false,
        },
      ]),
    });
    expect(discovered).toEqual(new Map([['remote-pkg', 'remote-pkg@^2.0.0']]));
  });

  it('traverses imports referring to the configured local packages', async () => {
    writeFiles({
      'style.css': "@import 'my-theme/extra.css';",
      'my-theme/package.json': JSON.stringify({ name: 'my-theme' }),
      'my-theme/extra.css': "@import 'nested-pkg';",
    });
    const discovered = await collectCssPackageImports({
      themeIndexes: new Set<ParsedTheme>([
        fileTheme('style.css'),
        {
          type: 'package',
          name: 'my-theme',
          specifier: abs('my-theme'),
          location: abs('.vivliostyle/themes/node_modules/my-theme'),
          registry: false,
          importPath: [],
        },
      ]),
    });
    expect(discovered).toEqual(new Map([['nested-pkg', 'nested-pkg']]));
  });

  it('skips packages resolvable from the project unless the version is unsatisfied', async () => {
    writeFiles({
      'style.css': [
        "@import 'installed-pkg';",
        "@import 'outdated-pkg@^9.0.0/a.css';",
        "@import 'fresh-pkg@^1.0.0/a.css';",
      ].join('\n'),
      'node_modules/installed-pkg/package.json': JSON.stringify({
        name: 'installed-pkg',
        version: '1.0.0',
      }),
      'node_modules/outdated-pkg/package.json': JSON.stringify({
        name: 'outdated-pkg',
        version: '1.0.0',
      }),
      'node_modules/fresh-pkg/package.json': JSON.stringify({
        name: 'fresh-pkg',
        version: '1.2.0',
      }),
    });
    const discovered = await collectCssPackageImports({
      themeIndexes: new Set([fileTheme('style.css')]),
    });
    expect(discovered).toEqual(
      new Map([['outdated-pkg', 'outdated-pkg@^9.0.0']]),
    );
  });

  it('does not traverse the imports of the packages resolved from the project', async () => {
    writeFiles({
      'style.css': "@import 'installed-pkg';",
      'node_modules/installed-pkg/package.json': JSON.stringify({
        name: 'installed-pkg',
        version: '1.0.0',
        style: 'theme.css',
      }),
      'node_modules/installed-pkg/theme.css': "@import 'hidden-pkg';",
    });
    const discovered = await collectCssPackageImports({
      themeIndexes: new Set([fileTheme('style.css')]),
    });
    expect(discovered.size).toBe(0);
  });

  it('does not install packages referring to themselves and follows their imports', async () => {
    writeFiles({
      'package.json': JSON.stringify({
        name: 'my-theme',
        version: '3.0.0',
        exports: { '.': './theme.css', './*': './css/*.css' },
      }),
      'theme.css': "@import 'remote-pkg';",
      'css/footnote.css': "@import 'other-pkg@^1.0.0';",
      'example.css': "@import 'my-theme@^2.0.0';\n@import 'my-theme/footnote';",
    });
    const discovered = await collectCssPackageImports({
      themeIndexes: new Set([fileTheme('example.css')]),
    });
    expect(discovered).toEqual(
      new Map([
        ['remote-pkg', 'remote-pkg'],
        ['other-pkg', 'other-pkg@^1.0.0'],
      ]),
    );
  });

  it('keeps the first specifier for conflicting versions', async () => {
    const warn = vi.spyOn(Logger, 'logWarn').mockImplementation(() => {});
    writeFiles({
      'style.css': "@import 'pkg@^1.0.0/a.css';\n@import 'pkg@^2.0.0/b.css';",
    });
    const discovered = await collectCssPackageImports({
      themeIndexes: new Set([fileTheme('style.css')]),
    });
    expect(discovered).toEqual(new Map([['pkg', 'pkg@^1.0.0']]));
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('conflicting versions: pkg@^1.0.0, pkg@^2.0.0'),
    );
  });

  it('accepts intersecting version ranges without a warning', async () => {
    const warn = vi.spyOn(Logger, 'logWarn').mockImplementation(() => {});
    writeFiles({
      'style.css': [
        "@import 'pkg@^1.0.0/a.css';",
        "@import 'pkg@>=1.2.0 <3.0.0/b.css';",
        "@import 'pkg@1.5.0/c.css';",
      ].join('\n'),
    });
    const discovered = await collectCssPackageImports({
      themeIndexes: new Set([fileTheme('style.css')]),
    });
    expect(discovered).toEqual(new Map([['pkg', 'pkg@^1.0.0']]));
    expect(warn).not.toHaveBeenCalled();
  });

  it('does not treat unversioned imports as conflicting with a versioned one', async () => {
    const warn = vi.spyOn(Logger, 'logWarn').mockImplementation(() => {});
    writeFiles({
      'style.css': [
        "@import 'pkg@^1.0.0';",
        "@import 'pkg/a.css';",
        "@import 'later/a.css';",
        "@import 'later@^2.0.0';",
      ].join('\n'),
    });
    const discovered = await collectCssPackageImports({
      themeIndexes: new Set([fileTheme('style.css')]),
    });
    expect(discovered).toEqual(
      new Map([
        ['pkg', 'pkg@^1.0.0'],
        ['later', 'later@^2.0.0'],
      ]),
    );
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('loadPostcssConfig', () => {
  it('returns undefined when the project has no PostCSS config', async () => {
    await expect(loadPostcssConfig(projectDir)).resolves.toBeUndefined();
  });

  it('reports an invalid PostCSS config', async () => {
    writeFiles({
      'postcss.config.cjs': 'module.exports = { plugins: [42] };',
    });
    await expect(loadPostcssConfig(projectDir)).rejects.toThrow(
      'Failed to load the PostCSS config',
    );
  });

  it('applies the plugins to the transformed CSS', async () => {
    writeFiles({
      '.vivliostyle/style.css': '',
      'postcss.config.cjs':
        "module.exports = { plugins: [require('./postcss-plugin.cjs')] };",
      'postcss-plugin.cjs': `
        module.exports = {
          postcssPlugin: 'test-plugin',
          Declaration: {
            color: (decl) => {
              decl.value = 'blue';
            },
          },
        };
      `,
    });
    const result = await transformCssImports({
      code: 'h1 { color: red; }',
      importer: abs('.vivliostyle/style.css'),
      importerUrlPath: '/style.css',
      resolver: createResolver(),
      postcssConfig: await loadPostcssConfig(projectDir),
    });
    expect(result.errors).toEqual([]);
    expect(result.code).toBe('h1 { color: blue; }');
  });

  it('rewrites the bare imports emitted by the plugins', async () => {
    writeFiles({
      '.vivliostyle/themes/node_modules/theme-a/package.json': JSON.stringify({
        name: 'theme-a',
        main: 'theme.css',
      }),
      '.vivliostyle/themes/node_modules/theme-a/theme.css': '',
      '.vivliostyle/style.css': '',
      'postcss.config.cjs':
        "module.exports = { plugins: [require('./postcss-plugin.cjs')] };",
      'postcss-plugin.cjs': `
        module.exports = {
          postcssPlugin: 'test-plugin',
          Once(root, { AtRule }) {
            root.prepend(new AtRule({ name: 'import', params: "'theme-a'" }));
          },
        };
      `,
    });
    const result = await transformCssImports({
      code: 'h1 { color: red; }',
      importer: abs('.vivliostyle/style.css'),
      importerUrlPath: '/style.css',
      resolver: createResolver(),
      postcssConfig: await loadPostcssConfig(projectDir),
    });
    expect(result.errors).toEqual([]);
    expect(result.code).toContain(
      "@import 'themes/node_modules/theme-a/theme.css';",
    );
  });

  it('reports the errors thrown by the plugins without changing the code', async () => {
    writeFiles({
      '.vivliostyle/style.css': '',
      'postcss.config.cjs':
        "module.exports = { plugins: [require('./postcss-plugin.cjs')] };",
      'postcss-plugin.cjs': `
        module.exports = {
          postcssPlugin: 'test-plugin',
          Once() {
            throw new Error('plugin failure');
          },
        };
      `,
    });
    const result = await transformCssImports({
      code: 'h1 { color: red; }',
      importer: abs('.vivliostyle/style.css'),
      importerUrlPath: '/style.css',
      resolver: createResolver(),
      postcssConfig: await loadPostcssConfig(projectDir),
    });
    expect(result.code).toBe('h1 { color: red; }');
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].message).toMatch('plugin failure');
  });

  it('inlines the external source map requested by the config file', async () => {
    const warn = vi.spyOn(Logger, 'logWarn').mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    writeFiles({
      '.vivliostyle/style.css': '',
      'postcss.config.cjs':
        "module.exports = { map: { inline: false }, plugins: [require('./postcss-plugin.cjs')] };",
      'postcss-plugin.cjs': `
        module.exports = {
          postcssPlugin: 'test-plugin',
          Declaration: {
            color: (decl) => {
              decl.value = 'blue';
            },
          },
        };
      `,
    });
    const result = await transformCssImports({
      code: 'h1 { color: red; }',
      importer: abs('.vivliostyle/style.css'),
      importerUrlPath: '/style.css',
      resolver: createResolver(),
      postcssConfig: await loadPostcssConfig(projectDir),
    });
    expect(result.errors).toEqual([]);
    expect(result.code).toContain(
      'sourceMappingURL=data:application/json;base64',
    );
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe('resolvePostcssConfig', () => {
  it('returns undefined for a temporary server root', async () => {
    await expect(
      resolvePostcssConfig({ postcss: UseTemporaryServerRoot }),
    ).resolves.toBeUndefined();
  });

  it('searches the config file from the specified directory', async () => {
    writeFiles({
      'sub/postcss.config.cjs': 'module.exports = { plugins: [] };',
    });
    const config = await resolvePostcssConfig({ postcss: abs('sub') });
    expect(config?.file).toBe(abs('sub/postcss.config.cjs'));
  });

  it('uses the inline config without searching for a config file', async () => {
    writeFiles({
      '.vivliostyle/style.css': '',
      // Would fail to load if the config file was searched
      'postcss.config.cjs': 'module.exports = { plugins: [42] };',
    });
    const postcssConfig = await resolvePostcssConfig({
      postcss: {
        map: false,
        plugins: [
          {
            postcssPlugin: 'test-plugin',
            Declaration: {
              color: (decl) => {
                decl.value = 'blue';
              },
            },
          },
        ],
      },
    });
    expect(postcssConfig?.file).toBeUndefined();
    expect(postcssConfig?.options).toEqual({ map: false });
    const result = await transformCssImports({
      code: 'h1 { color: red; }',
      importer: abs('.vivliostyle/style.css'),
      importerUrlPath: '/style.css',
      resolver: createResolver(),
      postcssConfig,
    });
    expect(result.errors).toEqual([]);
    expect(result.code).toBe('h1 { color: blue; }');
  });

  it('coerces the external source map option into an inline map with a warning', async () => {
    const warn = vi.spyOn(Logger, 'logWarn').mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    const postcss = { map: { inline: false } };
    const postcssConfig = await resolvePostcssConfig({ postcss });
    expect(postcssConfig?.options.map).toEqual({ inline: true });
    expect(warn).toHaveBeenCalledOnce();
    // The dev server resolves the config on every transform request; the
    // warning must not repeat for the same config object
    await resolvePostcssConfig({ postcss });
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe('validateThemeCssDependencies', () => {
  it('rejects file themes with unresolved imports', async () => {
    writeFiles({
      'style.css': "@import 'missing-theme';",
    });
    const theme: ParsedTheme = {
      type: 'file',
      name: 'style.css',
      source: abs('style.css'),
      location: abs('style.css'),
    };
    await expect(
      validateThemeCssDependencies({
        entryContextDir: projectDir,
        workspaceDir: projectDir,
        themesDir: abs('themes'),
        themeIndexes: new Set([theme]),
        postcss: projectDir,
      }),
    ).rejects.toThrow('Could not resolve the CSS import: missing-theme');
  });

  it('accepts themes whose import graphs are fully resolvable', async () => {
    writeFiles({
      'themes/node_modules/theme-a/package.json': JSON.stringify({
        name: 'theme-a',
        main: 'theme.css',
      }),
      'themes/node_modules/theme-a/theme.css': '',
      'style.css': "@import 'theme-a';",
    });
    const theme: ParsedTheme = {
      type: 'file',
      name: 'style.css',
      source: abs('style.css'),
      location: abs('style.css'),
    };
    await expect(
      validateThemeCssDependencies({
        entryContextDir: projectDir,
        workspaceDir: projectDir,
        themesDir: abs('themes'),
        themeIndexes: new Set([theme]),
        postcss: projectDir,
      }),
    ).resolves.toBeUndefined();
  });

  it('validates file themes at their source locations', async () => {
    // The workspace copy of the theme exists but its sibling does not,
    // as copyAssets runs after the validation
    writeFiles({
      'theme.css': "@import 'base.css';",
      'base.css': '',
      '.vivliostyle/theme.css': "@import 'base.css';",
    });
    const theme: ParsedTheme = {
      type: 'file',
      name: 'theme.css',
      source: abs('theme.css'),
      location: abs('.vivliostyle/theme.css'),
    };
    await expect(
      validateThemeCssDependencies({
        entryContextDir: projectDir,
        workspaceDir: abs('.vivliostyle'),
        themesDir: abs('.vivliostyle/themes'),
        themeIndexes: new Set([theme]),
        postcss: projectDir,
      }),
    ).resolves.toBeUndefined();
  });
});

describe('extractThemePageSizeCss', () => {
  const extract = (
    themes: ParsedTheme[],
    options: Partial<Parameters<typeof extractThemePageSizeCss>[0]> = {},
  ) =>
    extractThemePageSizeCss({
      themes,
      entryContextDir: projectDir,
      workspaceDir: abs('.vivliostyle'),
      themesDir: abs('.vivliostyle/themes'),
      postcss: UseTemporaryServerRoot,
      proxy: undefined,
      ignoreHttpsErrors: false,
      ...options,
    });
  const fileTheme = (rel: string): ParsedTheme => ({
    type: 'file',
    name: rel,
    source: abs(rel),
    location: abs(upath.join('.vivliostyle', rel)),
  });
  const minify = (css: string) =>
    css
      .replaceAll(/\s+/gv, ' ')
      .replaceAll(/ ?([\{\};]) ?/gv, '$1')
      .replaceAll(';}', '}')
      .trim();

  it('keeps only the declarations related to the page size', async () => {
    writeFiles({
      'theme.css': `
        @charset "utf-8";
        /* comment */
        @font-face { font-family: f; src: url(f.woff); }
        :root {
          --size: 30em 45em;
          --icon: url(icon.png);
          color: red;
          font-family: serif;
          font-size: 9pt;
          line-height: 1.5;
          -epub-writing-mode: vertical-rl;
          WRITING-MODE: vertical-rl !important;
        }
        h1 { margin: 1em; }
        @page {
          size: var(--size);
          page-orientation: rotate-left;
          margin: 20mm !important;
          marks: crop;
          bleed: 3mm;
          crop-marks-line-color: red;
          @bottom-center { --x: 1; content: counter(page); }
        }
        @page :first { counter-reset: page 10; }
        @page sec { size: A5; }
        @page:first { margin: 0; size: A6; }
        @PAGE:Left { margin: 0; }
        section {
          page: sec;
          & h1 { page: auto; color: red; }
          @media print { direction: rtl; color: red; }
        }
        @media screen { h1 { color: red; } }
        @media print { @supports (size: A5) { @page { size: A5; } } }`,
    });
    expect(minify(await extract([fileTheme('theme.css')]))).toBe(
      minify(`
        :root {
          --size: 30em 45em;
          font-family: serif;
          font-size: 9pt;
          line-height: 1.5;
          -epub-writing-mode: vertical-rl;
          WRITING-MODE: vertical-rl !important
        }
        @page { size: var(--size); page-orientation: rotate-left; marks: crop; bleed: 3mm; crop-marks-line-color: red }
        @page sec { size: A5 }
        @page:first { size: A6 }
        section {
          page: sec;
          & h1 { page: auto }
          @media print { direction: rtl }
        }
        @media print { @supports (size: A5) { @page { size: A5 } } }`),
    );
  });

  it('ignores the rules invalidated by a stray semicolon', async () => {
    writeFiles({
      'theme.css': `
        :root { page: a };
        h1 { color: red }
        @page a { size: A4 };
        /* comment */
        @layer invalid;
        @page a { size: A5 }
        @layer b;;
        @page b { size: A5 }
        @media print {
          h1 { color: red };
          @page c { size: A5 }
          @page d { size: A4; margin: 0;; marks: crop; @top-left {} bleed: 3mm };
        }
        h2 {
          color: red;;
          page: e;
          & a { color: red };
          page: invalid;
          & b { page: invalid }
          & i { page: f }
        };
        @namespace invalid 'x';
        h3 { color: red };`,
      'import.css': "h1 {}; @import 'theme.css'; h2 {} h3 { page: g }",
    });
    expect(await extract([fileTheme('import.css')])).toBe(
      'h3 {\n    page: g;\n}',
    );
    const css = await extract([fileTheme('theme.css')]);
    expect(css).not.toContain('};');
    expect(minify(css)).toBe(
      minify(`
        :root { page: a }
        @page a { size: A4 }
        @layer b;
        @media print { @page d { size: A4; bleed: 3mm } }
        h2 { page: e; & i { page: f } }`),
    );
  });

  it('keeps the order of the cascade layers', async () => {
    writeFiles({
      'theme.css': `
        @layer reset, base;
        @layer theme { h1 { color: red; } }
        @layer { h1 { color: red; } }
        @layer late { @page { size: A4; } }
        @layer theme { @page { size: A5; } }`,
    });
    expect(minify(await extract([fileTheme('theme.css')]))).toBe(
      minify(`
        @layer reset, base;
        @layer theme;
        @layer late { @page { size: A4 } }
        @layer theme { @page { size: A5 } }`),
    );
  });

  it('terminates a layer statement left at the end of a block', async () => {
    writeFiles({
      'theme.css': `
        @media print { @layer a; h1 { color: red; } }
        @media print { @layer b { h1 { color: red; } } }
        @layer c;
        h1 { color: red; }`,
    });
    const css = await extract([fileTheme('theme.css')]);
    expect(css.replaceAll(/\s+/gv, ' ')).toBe(
      '@media print { @layer a; } @media print { @layer b; } @layer c;',
    );
  });

  it('keeps the layers of imports without contents', async () => {
    writeFiles({
      'theme.css': `
        @import 'https://example.com/a.css' layer(remote);
        @import 'missing.css' layer(missing);
        @import 'colors.css' layer(colors) screen;
        @import 'colors.css';
        @import 'colors.css' layer;
        @layer theme { @page { size: A5; } }`,
      'colors.css': 'h1 { color: red; }',
    });
    expect(minify(await extract([fileTheme('theme.css')]))).toBe(
      minify(`
        @layer remote;
        @layer missing;
        @media screen { @layer colors; }
        @layer theme { @page { size: A5; } }`),
    );
  });

  it('declares the namespace prefixes before the other rules', async () => {
    writeFiles({
      'a.css': `
        @import 'b.css' print;
        @namespace 'http://www.w3.org/2000/svg';
        @namespace h url(http://www.w3.org/1999/xhtml);
        h|section { page: a; }`,
      'b.css': `
        @namespace epub 'http://www.idpf.org/2007/ops';
        html, [epub|type='cover'] { page: b; }`,
      'c.css': `
        @namespace h url(http://www.w3.org/1999/xhtml);
        h1 { color: red; }`,
    });
    expect(
      minify(await extract([fileTheme('a.css'), fileTheme('c.css')])),
    ).toBe(
      minify(`
        @namespace epub 'http://www.idpf.org/2007/ops';
        @namespace h url(http://www.w3.org/1999/xhtml);
        @media print { html, [epub|type='cover'] { page: b; } }
        h|section { page: a; }`),
    );
    expect(await extract([fileTheme('c.css')])).toBe('');
  });

  it('inlines imported stylesheets with their conditions', async () => {
    writeFiles({
      'theme.css': `
        @import url('https://example.com/font.css');
        @import '/root.css';
        @import 'missing.css';
        @import 'css/a.css';
        @import url(css/b.css) layer(b) supports(display: grid) print and (color);
        @import 'theme-base/page' layer;
        @import 'css/b.css' screen, print;
        :root { --size: A5; }`,
      // Circular imports are ignored
      'css/a.css': "@import '../theme.css'; @import './c.css'; a { page: a; }",
      'css/b.css': '@page b { size: A4; margin: 0; }',
      'css/c.css': '@page c { size: A6; }',
      'node_modules/theme-base/package.json': JSON.stringify({
        name: 'theme-base',
        exports: { './page': './src/page.css' },
      }),
      'node_modules/theme-base/src/page.css': '@page { size: var(--size); }',
    });
    expect(minify(await extract([fileTheme('theme.css')]))).toBe(
      minify(`
        @page c { size: A6 }
        a { page: a }
        @media print and (color) {
          @supports (display: grid) { @layer b { @page b { size: A4 } } }
        }
        @layer { @page { size: var(--size) } }
        @media screen, print { @page b { size: A4 } }
        :root { --size: A5 }`),
    );
  });

  it('resolves percent-encoded imports', async () => {
    writeFiles({
      'theme.css': `
        @import './my%20page.css?v=%';
        @import 'css/%E8%A1%A8%E7%B4%99.css';
        @import './100%.css';`,
      'my page.css': '@page a { size: A4; }',
      'css/表紙.css': '@page b { size: A5; }',
      '100%.css': '@page c { size: A6; }',
    });
    expect(minify(await extract([fileTheme('theme.css')]))).toBe(
      '@page a{size: A4}@page b{size: A5}@page c{size: A6}',
    );
  });

  it('concatenates file and package themes in order', async () => {
    writeFiles({
      '.vivliostyle/themes/node_modules/theme-a/package.json': JSON.stringify({
        name: 'theme-a',
        style: 'theme.css',
      }),
      '.vivliostyle/themes/node_modules/theme-a/theme.css':
        '@page { size: A4; }',
      '.vivliostyle/themes/node_modules/theme-a/extra.css':
        '@page { size: A6; }',
      'empty.css': 'h1 { color: red; }',
      'theme.css': '@page { size: A5; }',
    });
    const packageTheme: ParsedTheme = {
      type: 'package',
      name: 'theme-a',
      specifier: 'theme-a',
      location: abs('.vivliostyle/themes/node_modules/theme-a'),
      registry: true,
    };
    expect(
      minify(
        await extract([
          packageTheme,
          fileTheme('empty.css'),
          fileTheme('theme.css'),
          { ...packageTheme, importPath: ['extra.css'] },
        ]),
      ),
    ).toBe('@page{size: A4}@page{size: A5}@page{size: A6}');
  });

  it('applies the PostCSS config of the project before the extraction', async () => {
    writeFiles({ 'theme.css': '@page { paper: A5; }' });
    const css = await extract([fileTheme('theme.css')], {
      postcss: {
        plugins: [
          {
            postcssPlugin: 'test',
            Declaration: {
              paper(decl) {
                decl.prop = 'size';
              },
            },
          },
        ],
      },
    });
    expect(minify(css)).toBe('@page{size: A5}');
  });

  it('escapes the end tag of the style element', async () => {
    writeFiles({
      'theme.css': `
        :root { --x: "</style><script>"; --y: a/*</style>*/ "</STYLE >"; }
        [title="</style>"] { font-size: 1em; }
        @namespace x "</style><script>";`,
    });
    const css = await extract([fileTheme('theme.css')]);
    expect(css).toContain('--x:');
    expect(css).toContain('--y:');
    expect(css).toContain('[title=');
    expect(css).toMatch(/^@namespace x "[^"]*";$/mv);
    expect(css).not.toMatch(/<\/style/iv);
  });

  it('skips a broken stylesheet', async () => {
    writeFiles({ 'broken.css': '@page {', 'theme.css': '@page { size: A5; }' });
    expect(
      minify(await extract([fileTheme('broken.css'), fileTheme('theme.css')])),
    ).toBe('@page{size: A5}');
  });

  describe('with a theme specified with a URL', () => {
    const theme: ParsedTheme = {
      type: 'uri',
      name: 'theme.css',
      location: 'https://example.com/theme.css',
    };
    const fetch = vi.fn<typeof globalThis.fetch>();

    beforeEach(() => {
      fetch.mockReset();
      vi.stubEnv('HTTP_PROXY', '');
      vi.stubGlobal('fetch', fetch);
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      vi.doUnmock('undici');
    });

    it('fetches the theme', async () => {
      fetch.mockResolvedValueOnce(
        new Response(
          "@import 'a.css' layer(a); @page { size: A5; margin: 0; }",
        ),
      );
      expect(minify(await extract([theme]))).toBe('@layer a;@page{size: A5}');
      expect(fetch.mock.calls[0][0]).toBe(theme.location);
    });

    it('escapes the end tag of the style element', async () => {
      fetch.mockResolvedValueOnce(
        new Response('@namespace x "</style><script>"; @page { size: A5; }'),
      );
      const css = await extract([theme]);
      expect(css).toContain('@namespace x');
      expect(css).not.toMatch(/<\/style/iv);
    });

    it('fetches the theme once until the cache is cleared', async () => {
      fetch.mockImplementation(() =>
        Promise.resolve(
          new Response('@namespace h "x"; @page { size: A5; margin: 0; }'),
        ),
      );
      const [first, ...rest] = await Promise.all([
        extract([theme]),
        extract([theme, theme]),
        extract([theme]),
      ]);
      expect(minify(first)).toBe('@namespace h "x";@page{size: A5}');
      expect(minify(rest[0])).toBe(
        '@namespace h "x";@page{size: A5}@page{size: A5}',
      );
      expect(rest[1]).toBe(first);
      expect(fetch).toHaveBeenCalledTimes(1);
      clearRemoteThemeCache();
      expect(await extract([theme])).toBe(first);
      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('warns only once about a theme that cannot be fetched', async () => {
      const warn = vi.spyOn(Logger, 'logWarn').mockImplementation(() => {});
      fetch.mockResolvedValue(new Response('', { status: 404 }));
      expect(await extract([theme])).toBe('');
      expect(await extract([theme])).toBe('');
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining(theme.location),
      );
    });

    it('accepts insecure certificates with ignoreHttpsErrors', async () => {
      const Agent = vi.fn<(options: object) => void>();
      vi.doMock('undici', () => ({
        Agent,
        EnvHttpProxyAgent: vi.fn<() => void>(),
        fetch: () => Promise.resolve(new Response('@page { size: A5; }')),
      }));
      expect(minify(await extract([theme], { ignoreHttpsErrors: true }))).toBe(
        '@page{size: A5}',
      );
      expect(Agent).toHaveBeenCalledWith({
        connect: { rejectUnauthorized: false },
      });
      expect(fetch).not.toHaveBeenCalled();
    });
  });
});
