import { JSDOM, VirtualConsole } from 'jsdom';
import { describe, expect, it } from 'vitest';
import serializeToXml from 'w3c-xmlserializer';

import { XML_DECLARATION } from '../src/constants.js';
import {
  createElement,
  findAllElements,
  findElement,
  getAttribute,
  getBody,
  getTitle,
  parseHtml,
  parseXhtml,
  renameElement,
  serializeHtml,
  serializeXhtml,
  setAttribute,
  setInnerHtml,
  setTitle,
} from '../src/processor/dom.js';

const virtualConsole = new VirtualConsole();

describe('serialization matches the DOM', () => {
  const htmlCases: Record<string, string> = {
    'omitted tags': '<!doctype html><p>a<p>b<table><tr><td>1<td>2</table>',
    'foreign content':
      '<!doctype html><svg viewBox="0 0 1 1"><foreignObject><p>a</p></foreignObject><use xlink:href="#a"/></svg><math><mi>x</mi></math>',
    'raw text':
      '<!doctype html><script>if(a<b&&c){}</script><style>a>b{}</style><!-- c -->',
    noscript: '<!doctype html><body><noscript><p>a &amp; b</p></noscript>',
    template: '<!doctype html><template><p>x</p></template>',
    'leading newlines':
      '<!doctype html><pre>\n\nb</pre><textarea>\n\na</textarea>',
    'entities and attributes':
      '<!doctype html><input disabled><nav epub:type="toc" data-a="1&amp;&quot;">&nbsp;&copy;</nav>',
    'legacy doctype':
      '<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Strict//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-strict.dtd"><p>a',
    'no doctype': '<html xmlns="http://www.w3.org/1999/xhtml"><p>a',
  };
  it.each(Object.entries(htmlCases))('HTML: %s', (_, html) => {
    const dom = new JSDOM(html, { virtualConsole });
    const document = parseHtml(html);
    expect(serializeHtml(document)).toBe(dom.serialize());
    expect(serializeXhtml(document)).toBe(
      `${XML_DECLARATION}\n${serializeToXml(dom.window.document)}`,
    );
  });

  const wrap = (body: string, prolog = '') =>
    `${prolog}<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ja"><head><title>t</title></head><body>${body}</body></html>`;
  const xhtmlCases: Record<string, string> = {
    'XML declaration and doctype': wrap(
      '<p/>',
      '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n',
    ),
    'public doctype': wrap(
      '<p/>',
      '<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd">',
    ),
    'custom entities': wrap(
      '<p>&nbsp;&foo;</p>',
      '<!DOCTYPE html [<!ENTITY nbsp "&#160;"><!ENTITY foo "bar">]>',
    ),
    'namespaced attributes': wrap(
      '<nav epub:type="toc"><ol/></nav><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="#a"/></svg>',
    ),
    'prefixed elements': wrap(
      '<m:math xmlns:m="http://www.w3.org/1998/Math/MathML"><m:mi>x</m:mi></m:math>',
    ),
    'CDATA, comments and processing instructions': wrap(
      '<?foo bar?><!-- c --><script><![CDATA[a < b]]></script>',
      '<?xml-stylesheet href="a.css"?><!-- d -->',
    ),
  };
  it.each(Object.entries(xhtmlCases))('XHTML: %s', (_, xhtml) => {
    const dom = new JSDOM(xhtml, {
      contentType: 'application/xhtml+xml',
      virtualConsole,
    });
    expect(serializeXhtml(parseXhtml(xhtml))).toBe(
      `${XML_DECLARATION}\n${serializeToXml(dom.window.document)}`,
    );
  });
});

it.each([
  ['HTML', parseHtml],
  ['XHTML', parseXhtml],
])('does not find elements in templates of %s', (_, parseDocument) => {
  const document = parseDocument(
    '<html xmlns="http://www.w3.org/1999/xhtml"><head></head><body><template><h1>a</h1></template><h1>b</h1></body></html>',
  );
  expect(findAllElements(document, (el) => el.tagName === 'h1')).toHaveLength(
    1,
  );
  expect(serializeXhtml(document)).toContain(
    '<template><h1>a</h1></template><h1>b</h1>',
  );
});

it('rejects malformed XHTML', () => {
  expect(() => parseXhtml('<html><p></html>')).toThrow('unexpected close tag');
  expect(() => parseXhtml('<p>&nbsp;</p>', 'file:///a/b.xhtml')).toThrow(
    /^file:\/\/\/a\/b\.xhtml:1:\d+: undefined entity/v,
  );
});

it('sets the document title without touching SVG titles', () => {
  const document = parseHtml('<body><svg><title>icon</title></svg>');
  expect(getTitle(document)).toBe('');
  setTitle(document, 'a < b');
  expect(serializeHtml(document)).toBe(
    '<html><head><title>a &lt; b</title></head><body><svg><title>icon</title></svg></body></html>',
  );
  expect(getTitle(parseHtml('<title>\n a \n b </title>'))).toBe('a b');
});

it('updates namespaced attributes by their qualified names', () => {
  const document = parseXhtml(
    '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="a" xml:lang="ja"/>',
  );
  const root = findElement(document, (el) => el.tagName === 'html')!;
  expect(getAttribute(root, 'xml:lang')).toBe('ja');
  setAttribute(root, 'xml:lang', 'en');
  setAttribute(root, 'xmlns:epub', 'b');
  expect(serializeXhtml(document)).toBe(
    `${XML_DECLARATION}\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="b" xml:lang="en"></html>`,
  );
});

it('renames an element with its attributes and children kept in place', () => {
  const document = parseHtml('<body>a<div id="x"><i>b</i>c</div>d');
  const div = findElement(document, (el) => el.tagName === 'div')!;
  renameElement(div, 'nav');
  setInnerHtml(findElement(document, (el) => el.tagName === 'i')!, '<b>1</b>2');
  getBody(document).childNodes.push(createElement('hr'));
  expect(serializeHtml(document)).toBe(
    '<html><head></head><body>a<nav id="x"><i><b>1</b>2</i>c</nav>d<hr></body></html>',
  );
});

it.each([
  `<!DOCTYPE html PUBLIC '"><script xmlns="http://www.w3.org/1999/xhtml"/><!--' 'a'>`,
  `<!DOCTYPE html SYSTEM 'a"><script xmlns="http://www.w3.org/1999/xhtml"/><!--'>`,
])('refuses to serialize a doctype that injects markup: %s', (doctype) => {
  const document = parseXhtml(
    `${doctype}<html xmlns="http://www.w3.org/1999/xhtml"/>`,
  );
  expect(() => serializeXhtml(document)).toThrow('document type declaration');
});

it('refuses to serialize an HTML doctype that injects markup as XML', () => {
  const document = parseHtml(`<!DOCTYPE html PUBLIC '"><script>a</script>'>`);
  expect(() => serializeXhtml(document)).toThrow('document type declaration');
});

it('reads the entities of the internal subset', () => {
  const document = parseXhtml(
    `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "a.dtd" [
      <!-- <!ENTITY a "comment"> -->
      <!ELEMENT a (#PCDATA)>
      <!ENTITY % b "parameter">
      <!ENTITY c SYSTEM "external">
      <!ENTITY a "1 > 0">
      <!ENTITY a 'again'>
    ]><html xmlns="http://www.w3.org/1999/xhtml"><head><title>&a;</title></head></html>`,
  );
  expect(getTitle(document)).toBe('1 > 0');
  expect(serializeXhtml(document)).toContain(
    '<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "a.dtd">',
  );
});

it('limits the text that entities expand to', () => {
  const xml = `<!DOCTYPE html [<!ENTITY a "${'a'.repeat(10_000)}">]><html xmlns="http://www.w3.org/1999/xhtml">${'&a;'.repeat(200)}</html>`;
  expect(() => parseXhtml(xml)).toThrow('expand to too much text');
});

it('reads unclosed entity declarations in linear time', () => {
  const xml = `<!DOCTYPE html [${`<!ENTITY a "b'>`.repeat(30_000)}]><html xmlns="http://www.w3.org/1999/xhtml"/>`;
  const start = performance.now();
  parseXhtml(xml);
  expect(performance.now() - start).toBeLessThan(2000);
});
