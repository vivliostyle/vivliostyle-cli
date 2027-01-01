import fs from 'node:fs';
import os from 'node:os';

import upath from 'upath';
import { afterEach, expect, it, vi } from 'vitest';

import { getTitle } from '../src/processor/dom.js';
import {
  ResourceLoader,
  resolveOutputPath,
} from '../src/processor/resource-loader.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(
  body: Uint8Array<ArrayBuffer> | string,
  contentType?: string,
  redirects: Record<string, string> = {},
) {
  const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    (url) => {
      if (url in redirects) {
        return Promise.resolve(
          new Response(null, {
            status: 302,
            headers: { location: redirects[url] },
          }),
        );
      }
      const response = new Response(body);
      if (contentType) {
        response.headers.set('content-type', contentType);
      } else {
        response.headers.delete('content-type');
      }
      return Promise.resolve(response);
    },
  );
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

// `日本` in Shift_JIS
const sjis = Buffer.from([0x93, 0xfa, 0x96, 0x7b]);
const sjisHtml = (head: string) =>
  new Uint8Array(
    Buffer.concat([
      Buffer.from(`${head}<title>`),
      sjis,
      Buffer.from('</title>'),
    ]),
  );

it.each([
  ['header', sjisHtml(''), 'text/html; charset=Shift_JIS'],
  [
    'duplicated headers',
    sjisHtml(''),
    'text/html; charset=Shift_JIS, text/html',
  ],
  ['meta charset', sjisHtml('<meta charset="shift_jis">'), 'text/html'],
  [
    'meta http-equiv',
    sjisHtml(
      '<meta http-equiv="Content-Type" content="text/html; charset=Shift_JIS">',
    ),
    undefined,
  ],
  ['default', '<title>日本</title>', 'text/html'],
  ['unknown charset', '<title>日本</title>', 'text/html; charset=foo'],
  ['UTF-8 BOM', '\uFEFF<title>日本</title>', 'text/html; charset=ISO-8859-1'],
  [
    'UTF-16 declared in ASCII',
    '<meta charset="utf-16"><title>日本</title>',
    'text/html',
  ],
  [
    'charset outside of declarations',
    '<!-- <meta charset="shift_jis"> --><meta name="description" content="charset=shift_jis"><title>日本</title>',
    'text/html',
  ],
])('decodes remote documents: %s', async (_, body, contentType) => {
  stubFetch(body, contentType);
  const document = await new ResourceLoader(
    'https://example.com/',
  ).loadDocument('https://example.com/');
  expect(getTitle(document)).toBe('日本');
});

it.each([
  ['text/html, text/html; charset=utf-8', 'text/html;charset=utf-8'],
  ['text/html; charset=utf-8, text/html', 'text/html;charset=utf-8'],
  ['text/html, foo, */*', 'text/html'],
  ['text/plain; charset=utf-8, text/html', 'text/html'],
  ['text/html; a="b, text/plain"', 'text/html;a="b, text/plain"'],
  ['foo', undefined],
])('extracts a MIME type from the header: %s', async (header, expected) => {
  stubFetch('', header);
  const { contentType } = await new ResourceLoader(
    'https://example.com/',
  ).fetch('https://example.com/');
  expect(contentType).toBe(expected);
});

it('parses remote XHTML documents and rejects other formats', async () => {
  stubFetch(
    '<html xmlns="http://www.w3.org/1999/xhtml"/>',
    'application/xhtml+xml',
  );
  const document = await new ResourceLoader(
    'https://example.com/',
  ).loadDocument('https://example.com/');
  expect(document.contentType).toBe('application/xhtml+xml');
  stubFetch('%PDF', 'application/pdf');
  await expect(
    new ResourceLoader('https://example.com/').loadDocument(
      'https://example.com/',
    ),
  ).rejects.toThrow('not an HTML document');
});

it('resolves subresources against the redirected URL and fetches them once', async () => {
  const fetch = stubFetch(
    '<img src="a.png"><img src="a.png#b"><img src="/b.png">',
    'text/html',
    { 'https://example.com/dir': '/dir/' },
  );
  const loader = new ResourceLoader('https://example.com/');
  const document = await loader.loadDocument('https://example.com/dir');
  await loader.fetchSubresources(document);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    'https://example.com/dir',
    'https://example.com/dir/',
    'https://example.com/dir/a.png',
    'https://example.com/b.png',
  ]);
});

it('negotiates HTML only for documents', async () => {
  const fetch = stubFetch('<img src="a.png">', 'text/html');
  const loader = new ResourceLoader('https://example.com/');
  const document = await loader.loadDocument('https://example.com/');
  await loader.fetchSubresources(document);
  const [documentHeaders, imageHeaders] = fetch.mock.calls.map(
    ([, init]) => new Headers(init?.headers),
  );
  expect(documentHeaders.get('accept')).toMatch(/^text\/html,/v);
  expect(imageHeaders.get('accept')).toBe('*/*');
  for (const headers of [documentHeaders, imageHeaders]) {
    expect(headers.get('accept-language')).toBe('en');
    expect(headers.get('user-agent')).toMatch(
      /^Mozilla\/5\.0 .* vivliostyle-cli\//v,
    );
  }
});

it('removes credentials only from requests', async () => {
  const fetch = stubFetch('<img src="/a.png">', 'text/html', {
    'https://example.com/': 'https://example.com/dir/',
  });
  const loader = new ResourceLoader('https://user:pass@example.com/');
  const document = await loader.loadDocument('https://user:pass@example.com/');
  expect(document.url).toBe('https://user:pass@example.com/dir/');
  await loader.fetchSubresources(document);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    'https://example.com/',
    'https://example.com/dir/',
    'https://example.com/a.png',
  ]);
});

it.each([
  ['malformed XHTML', '<p>&nbsp;</p>', 'application/xhtml+xml'],
  ['other formats', '%PDF', 'application/pdf'],
])('hides credentials in errors: %s', async (_, body, contentType) => {
  stubFetch(body, contentType);
  const error: unknown = await new ResourceLoader('https://example.com/')
    .loadDocument('https://user:pass@example.com/a')
    .catch((e: unknown) => e);
  expect(String(error)).toContain('https://example.com/a');
  expect(String(error)).not.toContain('pass');
});

it('collects subresources of nested frames', async () => {
  const pages: Record<string, [body: string, contentType: string]> = {
    'https://example.com/': ['<iframe src="a/"></iframe>', 'text/html'],
    'https://example.com/a/': [
      '<link rel="stylesheet" href="a.css"><iframe src="/"></iframe>',
      'text/html',
    ],
    'https://example.com/a/a.css': ['', 'text/css'],
  };
  const fetch = vi.fn<(url: string) => Promise<Response>>((url) => {
    const [body, contentType] = pages[url];
    return Promise.resolve(
      new Response(body, { headers: { 'content-type': contentType } }),
    );
  });
  vi.stubGlobal('fetch', fetch);
  const loader = new ResourceLoader('https://example.com/');
  const document = await loader.loadDocument('https://example.com/');
  await loader.fetchSubresources(document);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    'https://example.com/',
    'https://example.com/a/',
    'https://example.com/a/a.css',
  ]);
});

it('replaces a resource regardless of the URL notation', async () => {
  stubFetch('original');
  const loader = new ResourceLoader('https://example.com/');
  await loader.fetch('https://example.com/日本.html');
  loader.setResource('https://example.com/日本.html#a', {
    url: 'https://example.com/',
    body: Buffer.from('replaced'),
  });
  const { body } = await loader.fetch('https://example.com/日本.html');
  expect(body.toString()).toBe('replaced');
});

it('reports the reason of network errors', async () => {
  vi.stubGlobal('fetch', () =>
    Promise.reject(
      new TypeError('fetch failed', {
        cause: new Error('connect ECONNREFUSED'),
      }),
    ),
  );
  await expect(
    new ResourceLoader('https://example.com/').loadDocument(
      'https://example.com/a.html',
    ),
  ).rejects.toThrow('connect ECONNREFUSED (https://example.com/a.html)');
});

it('keeps commas in data URLs', async () => {
  const document = await new ResourceLoader(
    'https://example.com/',
  ).loadDocument('data:text/html,<title>a,b,c</title>');
  expect(getTitle(document)).toBe('a,b,c');
});

it.each(['../a.html', '..\\a.html', '/b\\..\\..\\a.html', '.'])(
  'rejects an output path outside of the output directory: %s',
  (localPath) => {
    expect(() => resolveOutputPath('/work/output', localPath)).toThrow(
      'outside of the output directory',
    );
  },
);

it.each([
  ['/a/b.html', '/work/output/a/b.html'],
  ['...draft.html', '/work/output/...draft.html'],
  ['..a/b.html', '/work/output/..a/b.html'],
])('resolves an output path: %s', (localPath, expected) => {
  expect(resolveOutputPath('/work/output', localPath)).toBe(expected);
});

it.each([
  ['another host', 'http://internal.example/admin'],
  ['another port', 'https://example.com:8443/admin'],
  ['another scheme', 'file:///etc/passwd'],
  ['cleartext HTTP', 'http://example.com/a.png'],
])('refuses to follow a redirect to %s', async (_, location) => {
  const fetch = stubFetch('secret', 'text/html', {
    'https://example.com/a.png': location,
  });
  await expect(
    new ResourceLoader('https://example.com/').fetch(
      'https://example.com/a.png',
    ),
  ).rejects.toThrow('Refused to follow the redirect');
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0][1]?.redirect).toBe('manual');
});

it('follows a redirect to HTTPS on the same host', async () => {
  stubFetch('<img src="a.png">', 'text/html', {
    'http://example.com/': 'https://example.com/',
  });
  const loader = new ResourceLoader('http://example.com/');
  const document = await loader.loadDocument('http://example.com/');
  expect(document.url).toBe('https://example.com/');
  expect(loader.contains('https://example.com/a.png')).toBe(true);
});

it('stops following a redirect loop', async () => {
  const fetch = stubFetch('', 'text/html', {
    'https://example.com/a': '/a',
  });
  await expect(
    new ResourceLoader('https://example.com/').fetch('https://example.com/a'),
  ).rejects.toThrow('Refused to follow the redirect');
  expect(fetch).toHaveBeenCalledTimes(21);
});

it.each([
  'file:///etc/passwd',
  'https://other.example/a.json',
  'https://example.com.other.example/',
])('refuses to load a resource outside of the root: %s', async (url) => {
  const fetch = stubFetch('secret');
  await expect(
    new ResourceLoader('https://example.com/book/').fetch(url),
  ).rejects.toThrow('Refused to load a resource outside of');
  expect(fetch).not.toHaveBeenCalled();
});

it('limits the depth of nested frames', async () => {
  const fetch = vi.fn<(url: string) => Promise<Response>>((url) => {
    const index = Number(new URL(url).searchParams.get('n'));
    return Promise.resolve(
      new Response(`<iframe src="/?n=${index + 1}"></iframe>`, {
        headers: { 'content-type': 'text/html' },
      }),
    );
  });
  vi.stubGlobal('fetch', fetch);
  const loader = new ResourceLoader('https://example.com/');
  const document = await loader.loadDocument('https://example.com/');
  await loader.fetchSubresources(document);
  expect(fetch).toHaveBeenCalledTimes(16);
});

it('does not take the query of a URL as a path', async () => {
  stubFetch('a', 'image/png');
  const loader = new ResourceLoader('https://example.com/');
  await loader.fetch('https://example.com/a.png?b/../c.json');
  const outputDir = fs.mkdtempSync(upath.join(os.tmpdir(), 'vs-loader-'));
  const saved = await loader.save({ outputDir, onError: () => {} });
  expect(saved.map(({ url }) => url)).toEqual(['a.png?b%2F..%2Fc.json']);
  expect(fs.readdirSync(outputDir)).toEqual(['a.png?b%2F..%2Fc.json']);
});

it('rejects an output path behind a symbolic link', () => {
  const dir = fs.mkdtempSync(upath.join(os.tmpdir(), 'vs-loader-'));
  const outputDir = upath.join(dir, 'output');
  fs.mkdirSync(outputDir);
  fs.symlinkSync(dir, upath.join(outputDir, 'link'));
  expect(() => resolveOutputPath(outputDir, 'link/a.html')).toThrow(
    'outside of the output directory',
  );
  expect(resolveOutputPath(outputDir, 'a/b.html')).toBe(
    upath.join(outputDir, 'a/b.html'),
  );
});

it('does not load cleartext resources for an HTTPS entry', () => {
  const loader = new ResourceLoader('https://example.com/');
  expect(loader.contains('http://example.com/a.png')).toBe(false);
});

it('rejects an output path behind a link to a missing file', () => {
  const dir = fs.mkdtempSync(upath.join(os.tmpdir(), 'vs-loader-'));
  const outputDir = upath.join(dir, 'output');
  fs.mkdirSync(outputDir);
  fs.symlinkSync(upath.join(dir, 'missing.html'), upath.join(outputDir, 'a'));
  expect(() => resolveOutputPath(outputDir, 'a')).toThrow('cannot be resolved');
  expect(() => resolveOutputPath(outputDir, 'a/b.html')).toThrow(
    'cannot be resolved',
  );
});
