import { afterEach, expect, it, vi } from 'vitest';

import { getTitle } from '../src/processor/dom.js';
import {
  getRootUrl,
  ResourceLoader,
  resolveOutputPath,
} from '../src/processor/resource-loader.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(
  body: Uint8Array<ArrayBuffer> | string,
  contentType?: string,
  url?: string,
) {
  const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    () => {
      const response = new Response(body);
      if (contentType) {
        response.headers.set('content-type', contentType);
      } else {
        response.headers.delete('content-type');
      }
      if (url) {
        Object.defineProperty(response, 'url', { value: url });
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
  const document = await new ResourceLoader().loadDocument(
    'https://example.com/',
  );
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
  const { contentType } = await new ResourceLoader().fetch(
    'https://example.com/',
  );
  expect(contentType).toBe(expected);
});

it('parses remote XHTML documents and rejects other formats', async () => {
  stubFetch(
    '<html xmlns="http://www.w3.org/1999/xhtml"/>',
    'application/xhtml+xml',
  );
  const document = await new ResourceLoader().loadDocument(
    'https://example.com/',
  );
  expect(document.contentType).toBe('application/xhtml+xml');
  stubFetch('%PDF', 'application/pdf');
  await expect(
    new ResourceLoader().loadDocument('https://example.com/'),
  ).rejects.toThrow('not an HTML document');
});

it('resolves subresources against the redirected URL and fetches them once', async () => {
  const fetch = stubFetch(
    '<img src="a.png"><img src="a.png#b"><img src="/b.png">',
    'text/html',
    'https://example.com/dir/',
  );
  const loader = new ResourceLoader();
  const document = await loader.loadDocument('https://example.com/dir');
  await loader.fetchSubresources(document, () => true);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    'https://example.com/dir',
    'https://example.com/dir/a.png',
    'https://example.com/b.png',
  ]);
});

it('negotiates HTML only for documents', async () => {
  const fetch = stubFetch('<img src="a.png">', 'text/html');
  const loader = new ResourceLoader();
  const document = await loader.loadDocument('https://example.com/');
  await loader.fetchSubresources(document, () => true);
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
  const fetch = stubFetch(
    '<img src="/a.png">',
    'text/html',
    'https://example.com/dir/',
  );
  const loader = new ResourceLoader();
  const document = await loader.loadDocument('https://user:pass@example.com/');
  expect(document.url).toBe('https://user:pass@example.com/dir/');
  await loader.fetchSubresources(document, (url) =>
    url.startsWith(getRootUrl('https://user:pass@example.com/')),
  );
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    'https://example.com/',
    'https://example.com/a.png',
  ]);
});

it.each([
  ['malformed XHTML', '<p>&nbsp;</p>', 'application/xhtml+xml'],
  ['other formats', '%PDF', 'application/pdf'],
])('hides credentials in errors: %s', async (_, body, contentType) => {
  stubFetch(body, contentType);
  const error: unknown = await new ResourceLoader()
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
  const loader = new ResourceLoader();
  const document = await loader.loadDocument('https://example.com/');
  await loader.fetchSubresources(document, () => true);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    'https://example.com/',
    'https://example.com/a/',
    'https://example.com/a/a.css',
  ]);
});

it('replaces a resource regardless of the URL notation', async () => {
  stubFetch('original');
  const loader = new ResourceLoader();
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
    new ResourceLoader().loadDocument('https://example.com/a.html'),
  ).rejects.toThrow('connect ECONNREFUSED (https://example.com/a.html)');
});

it('keeps commas in data URLs', async () => {
  const document = await new ResourceLoader().loadDocument(
    'data:text/html,<title>a,b,c</title>',
  );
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
