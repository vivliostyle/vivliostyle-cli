import path from 'node:path';

import { fc, test } from '@fast-check/vitest';
import { parse } from 'parse5';
import { afterEach, expect, vi } from 'vitest';

import {
  findElement,
  getInnerHtml,
  type HtmlDocument,
  type HtmlParentNode,
  parseHtml,
  parseXhtml,
  serializeHtml,
  serializeXhtml,
  setInnerHtml,
  walkElements,
} from '../src/processor/dom.js';
import {
  ResourceLoader,
  resolveOutputPath,
} from '../src/processor/resource-loader.js';
import { sanitizeHtml } from '../src/processor/sanitize.js';

// oxlint-disable vitest/no-standalone-expect -- the rule does not know `test.prop`

// A fixed seed keeps a failure reproducible, and keeps changes that are not
// related to these properties from failing by chance
const seed = 20_270_101;

afterEach(() => {
  vi.unstubAllGlobals();
});

const fragments = (values: string[], maxLength: number) =>
  fc
    .array(fc.constantFrom(...values), { maxLength })
    .map((list) => list.join(''));

const tryCall = <T>(fn: () => T): T | undefined => {
  try {
    return fn();
  } catch {
    return undefined;
  }
};

const payload = '<img src=x onerror=alert(1)>';
const tagNames = `
  svg math mtext mi mo mn ms mglyph malignmark annotation-xml foreignObject
  desc title style script textarea noscript xmp iframe noembed noframes
  plaintext template select option table tbody tr td caption colgroup form
  button a p b i font div span img image nobr ruby rt details summary li dd
  frameset head body html h2 pre listing br object embed semantics use
  animate set g text path center em code dl meta link base
`
  .trim()
  .split(/\s+/v);
const attributes = [
  '',
  ` title="</title>${payload}"`,
  ` id="-->${payload}"`,
  ` alt="</style>${payload}"`,
  ' encoding="text/html"',
  ' encoding="application/xhtml+xml"',
  ' color="red"',
  ' href="javascript:alert(1)"',
  ' href=" java&#10;script:alert(1)"',
  ' xlink:href="javascript:alert(1)"',
  ' xlinkhref="javascript:alert(1)"',
  ' onclick="alert(1)"',
  ` data-a="</textarea></xmp></noscript>${payload}"`,
  ` style="a:</style>${payload}"`,
];
const texts = [
  'a',
  payload,
  '&lt;img src=x onerror=alert(1)&gt;',
  '<!--',
  '-->',
  '--!>',
  '<![CDATA[',
  ']]>',
  '<?a ',
  '</p>',
  '</br>',
];
const headingHtml = fc
  .array(
    fc.oneof(
      {
        weight: 5,
        arbitrary: fc
          .tuple(fc.constantFrom(...tagNames), fc.constantFrom(...attributes))
          .map(([tagName, attribute]) => `<${tagName}${attribute}>`),
      },
      {
        weight: 2,
        arbitrary: fc
          .constantFrom(...tagNames)
          .map((tagName) => `</${tagName}>`),
      },
      { weight: 2, arbitrary: fc.constantFrom(...texts) },
      { weight: 1, arbitrary: fc.string({ maxLength: 8 }) },
    ),
    { minLength: 1, maxLength: 12 },
  )
  .map((list) => list.join(''));

const activeTagNames = new Set(
  `
    script style iframe object embed applet foreignobject animate set use meta
    link base form input button textarea select template noscript xmp
    plaintext frameset
  `
    .trim()
    .split(/\s+/v),
);

const isActiveAttribute = ({ name, value }: { name: string; value: string }) =>
  /^on/iv.test(name) ||
  (/href|src/iv.test(name) &&
    /^[^!-\u{10FFFF}]*j[\t\n\r]*a[\t\n\r]*v[\t\n\r]*a[\t\n\r]*s/iv.test(value));

function findActiveContents(parent: HtmlParentNode): string[] {
  const elements = [...walkElements(parent)];
  return [
    ...elements
      .map((element) => element.tagName)
      .filter((tagName) => activeTagNames.has(tagName.toLowerCase())),
    ...elements.flatMap((element) =>
      element.attrs
        .filter((attribute) => isActiveAttribute(attribute))
        .map(({ name, value }) => `${name}="${value}"`),
    ),
  ];
}

// The way a heading takes to the table of contents and then to a browser
function renderHeadingInToc(html: string) {
  const source = parseHtml(`<!DOCTYPE html><body><h1>${html}</h1>`);
  const heading = findElement(source, (el) => el.tagName === 'h1');
  const sanitized = sanitizeHtml(heading ? getInnerHtml(heading) : '');
  const toc = parseHtml('<!DOCTYPE html><body><nav></nav>');
  const nav = findElement(toc, (el) => el.tagName === 'nav');
  setInnerHtml(
    // oxlint-disable-next-line typescript/no-non-null-assertion -- written in the line above
    nav!,
    `<ol><li><a href="a.html#b">${sanitized}</a></li></ol>`,
  );
  return { sanitized, toc };
}

test.prop([headingHtml], { seed, numRuns: 3000 })(
  'a sanitized heading has no active contents however it is parsed again',
  (html) => {
    const { sanitized, toc } = renderHeadingInToc(html);
    const written = serializeHtml(toc);
    expect(findActiveContents(parse(sanitized))).toEqual([]);
    expect(findActiveContents(parse(written))).toEqual([]);
    expect(findActiveContents(parseXhtml(serializeXhtml(toc)).root)).toEqual(
      [],
    );
  },
);

const markup = '<script xmlns="http://www.w3.org/1999/xhtml"/>';
const literal = fc
  .tuple(
    fc.constantFrom('"', "'"),
    fragments(['a', ' ', '"', "'", '>', '<', '--', ']', '[', markup], 6),
  )
  .map(([quote, value]) => `${quote}${value.replaceAll(quote, '')}${quote}`);
const externalId = fc.oneof(
  fc.constant(''),
  literal.map((systemId) => ` SYSTEM ${systemId}`),
  fc
    .tuple(literal, literal)
    .map(([publicId, systemId]) => ` PUBLIC ${publicId} ${systemId}`),
);
const declaration = fc.oneof(
  literal.map((value) => `<!ENTITY a ${value}>`),
  literal.map((value) => `<!ENTITY % a ${value}>`),
  literal.map((value) => `<!ENTITY a SYSTEM ${value}>`),
  literal.map((value) => `<!ENTITY a ${value}`),
  fc.constantFrom('<!-- a -->', '<!ELEMENT a (#PCDATA)>', '<?a b?>', ' '),
);
const internalSubset = fc.oneof(
  fc.constant(''),
  fc
    .array(declaration, { maxLength: 6 })
    .map((declarations) => ` [${declarations.join('')}]`),
);

const getTagNames = (parent: HtmlParentNode) =>
  [...walkElements(parent)].map((element) => element.tagName);

// Refusing to write a document is fine, but whatever is written must be read
// as the same elements
const getWrittenTagNames = (document: HtmlDocument) => {
  const written = tryCall(() => serializeXhtml(document));
  return written === undefined
    ? getTagNames(document.root)
    : getTagNames(parseXhtml(written).root);
};

test.prop([externalId, internalSubset], { seed, numRuns: 2000 })(
  'a doctype of XHTML adds no elements when the document is written',
  (id, subset) => {
    const document = tryCall(() =>
      parseXhtml(
        `<!DOCTYPE html${id}${subset}><html xmlns="http://www.w3.org/1999/xhtml"><head/></html>`,
      ),
    );
    fc.pre(document !== undefined);
    expect(getWrittenTagNames(document)).toEqual(['html', 'head']);
  },
);

test.prop([externalId], { seed, numRuns: 2000 })(
  'a doctype of HTML adds no elements when the document is written as XML',
  (id) => {
    // The HTML parser ends the doctype at `>` even inside of a literal, and
    // the rest becomes the content, which is not what this property is about
    const document = parseHtml(
      `<!DOCTYPE html${id.replaceAll('>', '')}><title>a</title>`,
    );
    expect(getWrittenTagNames(document)).toEqual(getTagNames(document.root));
  },
);

const localPath = fc
  .array(
    fc.tuple(
      fc.oneof(
        fc.constantFrom('..', '.', '', 'a', '...', '..a', 'a..', 'C:', '~'),
        fc.string({ maxLength: 4 }),
      ),
      fc.constantFrom('/', '\\'),
    ),
    { maxLength: 8 },
  )
  .map((segments) => segments.flat().join(''));

test.prop([localPath], { seed, numRuns: 3000 })(
  'an output path is inside of the output directory',
  (target) => {
    const outputPath = tryCall(() => resolveOutputPath('/work/output', target));
    const resolved = path.posix.resolve(
      (outputPath ?? '/work/output/a').replaceAll('\\', '/'),
    );
    expect(resolved).toMatch(/^\/work\/output\/./v);
  },
);

const location = fc.oneof(
  fc
    .tuple(
      fc.constantFrom('https:', 'http:', 'HTTPS:', 'file:', 'data:', ''),
      fc.constantFrom('//', '/', '\\\\', '\\/', ''),
      fc.constantFrom('', 'example.com@', 'a:b@'),
      fc.constantFrom(
        'example.com',
        'EXAMPLE.com',
        'example.com:443',
        'example.com:8443',
        'example.com.',
        'example.com.evil.example',
        'evil.example',
        'localhost',
        '127.0.0.1',
        '[::1]',
      ),
      fc.constantFrom('', '/', '/a', '/..', '?a', '#a', '\\a'),
    )
    .map((parts) => parts.join('')),
  fragments(
    [
      'https:',
      'http:',
      '//',
      '/',
      '\\',
      '@',
      ':',
      '.',
      '?',
      '#',
      ' ',
      '\t',
      'a',
    ],
    8,
  ),
);

test.prop([fc.constantFrom('http:', 'https:'), location], {
  seed,
  numRuns: 1000,
})(
  'a redirect never leads to another host or to cleartext',
  async (protocol, redirectTo) => {
    const fetch = vi
      .fn<(url: string) => Promise<Response>>()
      .mockResolvedValueOnce(
        new Response(null, { status: 302, headers: { location: redirectTo } }),
      )
      .mockResolvedValue(new Response('a'));
    vi.stubGlobal('fetch', fetch);
    const entry = `${protocol}//example.com/a`;
    await new ResourceLoader(entry).fetch(entry).catch(() => {});
    const requested = fetch.mock.calls.slice(1).map(([url]) => new URL(url));
    expect(
      requested.filter(
        (url) =>
          url.host !== 'example.com' ||
          (url.protocol !== 'https:' && url.protocol !== protocol),
      ),
    ).toEqual([]);
  },
);
