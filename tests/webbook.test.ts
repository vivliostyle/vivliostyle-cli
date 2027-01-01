import { vol } from 'memfs';
import { beforeEach, expect, it, vi } from 'vitest';

import './mocks/fs.js';
import './mocks/tmp.js';
import './mocks/fetch.js';
import type { VivliostyleConfigSchema } from '../src/config/schema.js';
import { getWebPubResourceMatcher } from '../src/processor/asset.js';
import { parseXhtml } from '../src/processor/dom.js';
import { formatHtml, runCommand, toTree } from './command-util.js';

const mockedThemeModule = vi.hoisted(() => ({
  checkThemeInstallationNecessity: vi.fn<() => boolean>(),
  getLocalThemePaths: vi.fn<() => string[]>(() => []),
  installThemeDependencies: vi.fn<() => void>(),
}));

vi.mock('../src/processor/theme', () => mockedThemeModule);

beforeEach(() => vol.reset());

it('generate webpub from single markdown file', async () => {
  vol.fromJSON({
    '/work/input/foo.md': '# Hi',
  });
  await runCommand(['build', './input/foo.md', '-o', 'output'], {
    cwd: '/work',
  });

  expect(toTree(vol, { dir: '/work/output' })).toMatchSnapshot('tree');
  const file = vol.toJSON();
  const manifest = JSON.parse(file['/work/output/publication.json'] as string);
  delete manifest.dateModified;
  expect(manifest).toMatchSnapshot('manifest');
});

it('generate webpub from vivliostyle.config.js', async () => {
  const themeDir = {
    'mytheme/package.json': JSON.stringify({
      name: 'mytheme',
      main: './%style%.css',
    }),
    'mytheme/%style%.css': '/* style */',
  };
  mockedThemeModule.checkThemeInstallationNecessity.mockImplementationOnce(
    () => true,
  );
  mockedThemeModule.installThemeDependencies.mockImplementationOnce(() => {
    vol.fromJSON(themeDir, '/work/input/.vivliostyle/themes/node_modules');
  });

  const config: VivliostyleConfigSchema = {
    entry: [
      { rel: 'cover', path: 'tmpl/cover-template.html', output: 'cover.html' },
      { rel: 'contents', path: 'tmpl/toc-template.html', output: 'index.html' },
      'doc/one.md',
      'doc/two.md',
      'doc/escape check%.md',
    ],
    output: ['/work/input/output', '/work/output'],
    toc: true,
    cover: 'cover.png',
    theme: ['../mytheme', './style sheet.css'],
    readingProgression: 'rtl',
  };
  vol.fromJSON({
    '/work/input/vivliostyle.config.json': JSON.stringify(config),
    '/work/input/doc/one.md': 'yuno',
    '/work/input/doc/two.md': 'yunocchi',
    '/work/input/doc/escape check%.md': 'txt',
    '/work/input/cover.png': '',
    '/work/input/style sheet.css': '/* style */',
    '/work/input/tmpl/cover-template.html':
      '<html><body><img role="doc-cover" data-test="true" /></body></html>',
    '/work/input/tmpl/toc-template.html':
      '<html><body><nav role="doc-toc" data-test="true"></nav></body></html>',
  });
  vol.fromJSON(themeDir, '/work');
  await runCommand(['build'], { cwd: '/work/input' });

  expect(toTree(vol, { dir: '/work/output' })).toMatchSnapshot('tree');
  const file = vol.toJSON();
  const manifest = JSON.parse(file['/work/output/publication.json']!);
  delete manifest.dateModified;
  expect(manifest).toMatchSnapshot('manifest');

  const manifest2 = JSON.parse(
    file['/work/input/output/publication.json'] as string,
  );
  delete manifest2.dateModified;
  expect(manifest2).toEqual(manifest);
});

it('generate webpub from a plain HTML', async () => {
  vol.fromJSON({
    '/work/input/webbook.html': `
      <!DOCTYPE html>
      <html lang="ja">
      <head>
        <link rel="stylesheet" type="text/css" href="style.css">
        <title>Doc title</title>
      </head>
      <body>
      </body>
      </html>
    `,
    '/work/input/style.css': '',
  });
  await runCommand(['build', 'input/webbook.html', '-o', 'output'], {
    cwd: '/work',
  });

  expect(toTree(vol, { dir: '/work/output' })).toMatchSnapshot('tree');
  const file = vol.toJSON();
  const manifest = JSON.parse(file['/work/output/publication.json']!);
  delete manifest.dateModified;
  expect(manifest).toMatchSnapshot('manifest');
  const entry = file['/work/output/webbook.html']!;
  expect(await formatHtml(entry)).toMatchSnapshot('entry');
});

it('generate webpub from a single-document publication', async () => {
  vol.fromJSON({
    '/work/input/webbook.html': `
      <html lang="en">
      <head>
        <title>Document with toc</title>
        <link rel="publication" href="#wp_manifest">
        <script type="application/ld+json" id="wp_manifest">
          ${JSON.stringify({
            '@context': [
              'https://schema.org',
              'https://www.w3.org/ns/wp-context',
            ],
            conformsTo: 'yuno',
            resources: ['assets/%E6%97%A5%E6%9C%AC%E8%AA%9E.svg'],
            readingOrder: [
              '#foo',
              '../bar.html',
              'subdir/index.html',
              'escape%20check%25.html',
            ],
          })}
        </script>
      </head>
      <body>

      </body>
      </html>
    `,
    '/work/input/subdir/index.html': `
      <!DOCTYPE html>
      <html lang="ja">
      <head>
        <title>Doc title</title>
        <link rel="stylesheet" href="../assets/subdir.css">
      </head>
      <body>
        <picture>
          <source srcset="../assets/subdir.svg 1x, ../assets/missing.svg 2x">
          <img src="../assets/日本語.svg" alt="Example image">
        </picture>
      </body>
      </html>
    `,
    '/work/input/escape check%.html': `
      <!DOCTYPE html>
      <html lang="ja">
      <head>
        <title>Escape check</title>
      </head>
      <body>
      </body>
      </html>
    `,
    '/work/input/assets/日本語.svg': '<svg></svg>',
    '/work/input/assets/subdir.css': '',
    '/work/input/assets/subdir.svg': '<svg></svg>',
  });
  await runCommand(['build', 'input/webbook.html', '-o', 'output'], {
    cwd: '/work',
  });

  expect(toTree(vol, { dir: '/work/output' })).toMatchSnapshot('tree');
  const file = vol.toJSON();
  const entry = file['/work/output/webbook.html']!;
  expect(await formatHtml(entry)).toMatchSnapshot('entry');
  expect(file['/work/output/escape check%.html']).toBe(
    file['/work/input/escape check%.html'],
  );
  expect(file['/work/output/assets/subdir.svg']).toBe(
    file['/work/input/assets/subdir.svg'],
  );
  expect(file['/work/output/assets/日本語.svg']).toBe(
    file['/work/input/assets/日本語.svg'],
  );
});

it('generate webpub from remote HTML documents with publication manifest', async () => {
  vol.fromJSON({
    '/remote/dir/index.html': `
      <html lang="en">
      <head>
        <title>Document</title>
        <link rel="publication" href="../publication.json">
      </head>
      <body>
      </body>
      </html>
    `,
    '/remote/dir/escape check%.html': `
      <!DOCTYPE html>
      <html lang="ja">
      <head>
        <title>Escape check</title>
      </head>
      <body>
      </body>
      </html>
    `,
    '/remote/publication.json': JSON.stringify({
      '@context': ['https://schema.org', 'https://www.w3.org/ns/pub-context'],
      conformsTo: 'yuno',
      resources: ['../assets/%E6%97%A5%E6%9C%AC%E8%AA%9E.png'],
      readingOrder: ['dir/index.html', 'dir/escape%20check%25.html'],
    }),
    '/assets/日本語.png': 'image',
  });
  await runCommand(
    ['build', 'https://example.com/remote/dir/', '-o', 'output'],
    { cwd: '/work' },
  );
  expect(toTree(vol, { dir: '/work/output' })).toMatchSnapshot('tree');
  const file = vol.toJSON();
  expect(file['/work/output/remote/dir/index.html']).toBe(
    file['/remote/dir/index.html'],
  );
  expect(file['/work/output/remote/publication.json']).toBe(
    file['/remote/publication.json'],
  );
  expect(file['/work/output/remote/dir/escape check%.html']).toBe(
    file['/remote/dir/escape check%.html'],
  );
  expect(file['/work/output/assets/日本語.png']).toBe(
    file['/assets/日本語.png'],
  );
});

it('generate webpub from a remote HTML document', async () => {
  vol.fromJSON({
    '/remote/foo bar%/escape check%.html': `
      <html lang="en">
      <head>
        <title>Document</title>
        <link rel="stylesheet" type="text/css" href="../%E3%81%82/%E6%97%A5%E6%9C%AC%E8%AA%9E.css">
      </head>
      <body>
      </body>
      </html>
    `,
    '/remote/あ/日本語.css': '/* css */',
  });
  await runCommand(
    [
      'build',
      'https://example.com/remote/foo%20bar%25/escape%20check%25.html',
      '-o',
      'output',
    ],
    { cwd: '/work' },
  );
  expect(toTree(vol, { dir: '/work/output' })).toMatchSnapshot('tree');
  const file = vol.toJSON();
  const manifest = JSON.parse(file['/work/output/publication.json']!);
  delete manifest.dateModified;
  expect(manifest).toMatchSnapshot('manifest');
  const entry = file['/work/output/remote/foo bar%/escape check%.html']!;
  expect(await formatHtml(entry)).toMatchSnapshot('entry');
  expect(file['/work/output/remote/あ/日本語.css']).toBe(
    file['/remote/あ/日本語.css'],
  );
});

it('retrieves subresources and reports missing ones', async () => {
  const files = {
    'doc/index.html': `<!DOCTYPE html><html><head>
      <link rel="stylesheet" href="style.css">
      <style>@import "inline.css";</style>
      </head><body>
      <img src="a.png#hash"><img src="missing.png">
      <img src="https://other.example.com/x.png"><img src="data:,x">
      <iframe src="frame.html"></iframe>
      <noscript><img src="noscript.png"></noscript>
      </body></html>`,
    'doc/style.css': '@import url("nested/a.css") print;',
    'doc/nested/a.css': '@import "../style.css"; @import "b.css";',
    'doc/nested/b.css': '',
    'doc/inline.css': '',
    'doc/a.png': '',
    'doc/noscript.png': '',
    'doc/frame.html': '',
  };
  vol.fromJSON(files, '/work/input');
  vol.fromJSON(files, '/remote');
  await runCommand(['build', 'input/doc/index.html', '-o', 'local'], {
    cwd: '/work',
  });
  await runCommand(['build', 'https://example.com/remote/doc/', '-o', 'http'], {
    cwd: '/work',
  });

  const expected = [
    ...Object.keys(files).map((v) => v.slice('doc/'.length)),
    'publication.json',
  ].toSorted();
  expect(Object.keys(vol.toJSON('/work/local', {}, true)).toSorted()).toEqual(
    expected,
  );
  expect(
    Object.keys(vol.toJSON('/work/http', {}, true))
      .map((v) => v.replace('remote/doc/', ''))
      .toSorted(),
  ).toEqual(expected);
});

it('retrieves resources whose names start with dots', async () => {
  vol.fromJSON({
    '/work/input/index.html':
      '<link rel="stylesheet" href="..theme/a.css"><img src="...b.png">',
    '/work/input/..theme/a.css': '',
    '/work/input/...b.png': '',
  });
  await runCommand(['build', './input/index.html', '-o', 'output'], {
    cwd: '/work',
  });
  expect(Object.keys(vol.toJSON('/work/output', {}, true))).toEqual(
    expect.arrayContaining(['..theme/a.css', '...b.png']),
  );
});

it('keeps an XHTML entry well-formed', async () => {
  vol.fromJSON({
    '/work/input/index.xhtml': `<?xml version="1.0" encoding="UTF-8"?>
      <html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title><meta charset="utf-8"/></head><body><br/></body></html>`,
  });
  await runCommand(['build', 'input/index.xhtml', '-o', 'output'], {
    cwd: '/work',
  });
  const xhtml = vol.readFileSync('/work/output/index.xhtml', 'utf8') as string;
  expect(xhtml).toContain('rel="publication"');
  expect(() => parseXhtml(xhtml)).not.toThrow();
});

it('does not write remote resources outside of the output directory', async () => {
  vol.fromJSON({
    '/remote/index.html': `<!DOCTYPE html>
      <img src="..%5C..%5C..%5Cescaped.png"><img src="a%5Cb.png">`,
    '/remote/..\\..\\..\\escaped.png': 'image',
    '/remote/a\\b.png': 'image',
  });
  const servedFiles = new Set(Object.keys(vol.toJSON()));
  await runCommand(['build', 'https://example.com/remote/', '-o', 'output'], {
    cwd: '/work/project',
  });
  const written = Object.keys(vol.toJSON()).filter((v) => !servedFiles.has(v));
  expect(written).toContain('/work/project/output/remote/a/b.png');
  expect(written.filter((v) => v.includes('escaped.png'))).toEqual([]);
});

it('generate webpub from a data URI input', async () => {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title></title></head><body>Hi</body></html>`;
  await runCommand(
    ['build', `data:text/html;charset=utf-8,${html}`, '-o', 'output'],
    { cwd: '/work' },
  );
  await runCommand(
    [
      'build',
      `data:text/html;base64,${Buffer.from(html).toString('base64')}`,
      '-o',
      'output2',
    ],
    { cwd: '/work' },
  );

  expect(toTree(vol, { dir: '/work/output' })).toMatchSnapshot('tree');
  const file = vol.toJSON();
  const entry = file['/work/output/index.html']!;
  const outHtml = await formatHtml(entry);
  expect(outHtml).toMatchSnapshot('html');
  expect(await formatHtml(file['/work/output2/index.html']!)).toBe(outHtml);
});

it('generate webpub with complex copyAsset settings', async () => {
  const config: VivliostyleConfigSchema = {
    copyAsset: {
      includes: ['node_modules/pkgB'],
      excludes: ['cover.png'],
      includeFileExtensions: ['jxl'],
      excludeFileExtensions: ['svg'],
    },
    entry: ['doc.md'],
    output: ['/work/output'],
    workspaceDir: '.vs',
  };
  vol.fromJSON({
    '/work/input/vivliostyle.config.json': JSON.stringify(config),
    '/work/input/package.json': '{}',
    '/work/input/doc.md': 'yuno',
    '/work/input/cover.png': '',
    '/work/input/assetA.jxl': '',
    '/work/input/assetB.svg': '',
    '/work/input/node_modules/pkgA/img.png': '',
    '/work/input/node_modules/pkgB/a.html': '',
    '/work/input/node_modules/pkgB/bar/b.html': '',
  });
  await runCommand(['build'], { cwd: '/work/input' });

  expect(toTree(vol, { dir: '/work/output' })).toMatchSnapshot('tree');
});

it('copy webpub assets properly', async () => {
  const themeDir = {
    'themeA/package.json': '{"main": "theme.css"}',
    'themeA/theme.css': '',
    'themeA/example/a.css': '',
    'themeA/templates/default/assets/a.png': '',
    'themeA/img/templates/a.png': '',
    '@org/themeB/package.json': '{"main": "theme.css"}',
    '@org/themeB/theme.css': '',
    '@org/themeB/example/a.css': '',
    '@org/themeB/templates/default/a.png': '',
  };
  mockedThemeModule.checkThemeInstallationNecessity.mockImplementationOnce(
    () => true,
  );
  mockedThemeModule.installThemeDependencies.mockImplementationOnce(() => {
    vol.fromJSON(themeDir, '/work/input/.vivliostyle/themes/node_modules');
  });

  const config: VivliostyleConfigSchema = {
    entry: ['doc.md'],
    output: ['/work/input/output'],
    theme: ['themeA', '@org/themeB'],
  };
  vol.fromJSON({
    '/work/input/vivliostyle.config.json': JSON.stringify(config),
    '/work/input/package.json': '{}',
    '/work/input/doc.md': 'yuno',
    '/work/input/node_modules/pkgA/a.html': '',
    '/work/input/node_modules/pkgA/a.css': '',
  });
  await runCommand(['build'], { cwd: '/work/input' });

  expect(toTree(vol, { dir: '/work/input/output' })).toMatchSnapshot();
});

it('excludes theme example and template files from the webpub resource matcher', () => {
  const matcher = getWebPubResourceMatcher({
    cwd: '/work/input/.vivliostyle',
    themesDir: '/work/input/.vivliostyle/themes',
    manifestPath: '/work/input/.vivliostyle/publication.json',
    outputs: [],
    entries: [],
    copyAsset: { includes: [], excludes: [], fileExtensions: ['png', 'css'] },
  });
  const themes = 'themes/node_modules';

  expect(matcher.match(`${themes}/themeA/theme.css`)).toBe(true);
  expect(matcher.match(`${themes}/themeA/img/templates/a.png`)).toBe(true);
  expect(matcher.match(`${themes}/themeA/example/a.png`)).toBe(false);
  expect(matcher.match(`${themes}/themeA/templates/default/a.png`)).toBe(false);
  expect(matcher.match(`${themes}/@org/themeB/theme.css`)).toBe(true);
  expect(matcher.match(`${themes}/@org/themeB/templates/default/a.png`)).toBe(
    false,
  );
});

it('copies theme packages mounted from the project node_modules', async () => {
  const config: VivliostyleConfigSchema = {
    entry: ['doc.md'],
    output: ['/work/output'],
    theme: './style.css',
  };
  vol.fromJSON({
    '/work/input/vivliostyle.config.json': JSON.stringify(config),
    '/work/input/doc.md': 'yuno',
    '/work/input/style.css': "@import 'theme-x';\nh1 { color: red; }\n",
    '/work/input/node_modules/theme-x/package.json': JSON.stringify({
      name: 'theme-x',
      main: 'theme.css',
    }),
    // Importing another mounted package exercises the drain loop of
    // copyMountedThemePackages
    '/work/input/node_modules/theme-x/theme.css':
      "@import 'theme-y';\nbody { color: blue; }\n",
    '/work/input/node_modules/theme-x/logo.png': '',
    '/work/input/node_modules/theme-x/templates/default/cover.png': '',
    '/work/input/node_modules/theme-y/package.json': JSON.stringify({
      name: 'theme-y',
      main: 'theme.css',
    }),
    '/work/input/node_modules/theme-y/theme.css': 'p { color: green; }\n',
  });
  await runCommand(['build'], { cwd: '/work/input' });

  const file = vol.toJSON();
  expect(file['/work/output/style.css']).toContain(
    "@import 'themes/node_modules/theme-x/theme.css';",
  );
  expect(file['/work/output/themes/node_modules/theme-x/theme.css']).toContain(
    "@import '../theme-y/theme.css';",
  );
  expect(file['/work/output/themes/node_modules/theme-y/theme.css']).toContain(
    'color: green',
  );
  expect(file).toHaveProperty([
    '/work/output/themes/node_modules/theme-x/logo.png',
  ]);
  expect(file).not.toHaveProperty([
    '/work/output/themes/node_modules/theme-x/templates/default/cover.png',
  ]);
  const manifest = JSON.parse(file['/work/output/publication.json'] as string);
  expect(manifest.resources).toEqual(
    expect.arrayContaining([
      'style.css',
      'themes/node_modules/theme-x/theme.css',
      'themes/node_modules/theme-x/logo.png',
      'themes/node_modules/theme-y/theme.css',
    ]),
  );
});

it('follows a publication link regardless of the case of its rel', async () => {
  vol.fromJSON({
    '/work/input/index.html':
      '<link rel="Publication" href="publication.json"><title>t</title>',
    '/work/input/c2.html': '<title>c2</title>',
    '/work/input/publication.json': JSON.stringify({
      '@context': ['https://schema.org', 'https://www.w3.org/ns/pub-context'],
      type: 'Book',
      conformsTo: 'https://www.w3.org/TR/pub-manifest/',
      name: 'Book title',
      readingOrder: ['index.html', 'c2.html'],
    }),
  });
  await runCommand(['build', 'input/index.html', '-o', 'output'], {
    cwd: '/work',
  });
  const file = vol.toJSON();
  expect(file).toHaveProperty(['/work/output/c2.html']);
  expect(JSON.parse(file['/work/output/publication.json']!).name).toBe(
    'Book title',
  );
});

it('builds remote entries with a legacy encoding and duplicated headers', async () => {
  // `日本` in Shift_JIS
  const body = Buffer.concat([
    Buffer.from(
      '<meta charset="shift_jis"><meta http-equiv="Content-Type" content="text/html; charset=Shift_JIS"><title>t</title>',
    ),
    Buffer.from([0x93, 0xfa, 0x96, 0x7b]),
  ]);
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
    const headers = new Headers({ 'content-type': 'text/html' });
    headers.append('content-type', 'text/html');
    return Promise.resolve(new Response(new Uint8Array(body), { headers }));
  });
  try {
    vol.fromJSON({
      '/work/vivliostyle.config.json': JSON.stringify({
        entry: 'https://example.com/dup/',
        output: 'output',
      }),
    });
    await runCommand(['build'], { cwd: '/work' });
  } finally {
    fetch.mockRestore();
  }
  const [, html] = Object.entries(vol.toJSON('/work/output')).find(([path]) =>
    path.endsWith('dup/index.html'),
  )!;
  expect(html).toContain('日本');
  expect(html).toContain('<meta charset="utf-8">');
  expect(html).toContain('content="text/html; charset=utf-8"');
});
