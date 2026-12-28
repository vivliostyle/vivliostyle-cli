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
  url?: string,
) {
  const fetch = vi.fn<(url: string) => Promise<Response>>(() => {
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
  });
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
  ['UTF-8 BOM', '\uFEFF<title>日本</title>', 'text/html'],
])('decodes remote documents: %s', async (_, body, contentType) => {
  stubFetch(body, contentType);
  const document = await new ResourceLoader().loadDocument(
    'https://example.com/',
  );
  expect(getTitle(document)).toBe('日本');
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

it('resolves output paths under the output directory', () => {
  expect(resolveOutputPath('/work/output', '/a/b.html')).toBe(
    '/work/output/a/b.html',
  );
});
