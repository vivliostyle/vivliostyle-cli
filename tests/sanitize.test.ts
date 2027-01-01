import { JSDOM } from 'jsdom';
import { expect, it } from 'vitest';

import { sanitizeHtml } from '../src/processor/sanitize.js';

it.each([
  '<ruby>漢<rp>(</rp><rt>かん</rt><rp>)</rp></ruby>',
  '<span class="a b" id="c" style="color:red" lang="en" data-foo-bar="1" aria-hidden="true">x</span>',
  '<a href="../foo.html?a#b">x</a><a href="mailto:a@example.com">y</a>',
  '<a href="ftp://example.com/a">x</a><a href="sms:+123">y</a>',
  '<img src="図1:a.png"><img src="%E5%9B%B31:a.png"><img src="./a:b.png">',
  '<img src="a.png" srcset="b.png 2x" alt="c">',
  '<math display="inline"><msup><mi>x</mi><mn>2</mn></msup></math>',
  '<svg viewBox="0 0 1 1"><path d="M0 0" stroke-width="2"></path></svg>',
  '<math><mtable columnlines="solid"><mtr><mtd columnspan="2"><mo largeop="true">x</mo></mtd></mtr></mtable></math>',
  '<svg><filter id="a"><feGaussianBlur stdDeviation="2"></feGaussianBlur></filter><rect filter="url(#a)"></rect></svg>',
  '<svg><image href="data:image/png;base64,AA"></image><image xlink:href="a.png"></image></svg>',
  '<svg><linearGradient id="a" xlink:href="#b"></linearGradient></svg>',
  '<picture><source media="(min-width: 1px)" srcset="a.png"><img src="b.png"></picture>',
  '<svg role="img"><title>Warning</title><desc>a &#x3C; b</desc><path d="M0 0"></path></svg>',
  '<svg><switch><g></g><text systemLanguage="ja">x</text></switch></svg>',
  'a &#x26; b &#x3C; c',
])('keeps %s', (html) => {
  expect(sanitizeHtml(html)).toBe(html);
});

it.each([
  ['<script>alert(1)</script>a', 'a'],
  ['<b onclick="alert(1)">a</b>', '<b>a</b>'],
  ['<a href="javascript:alert(1)">a</a>', '<a>a</a>'],
  ['<a href="JavaScript:alert(1)">a</a>', '<a>a</a>'],
  ['<a href="DATA:text/html,b">a</a>', '<a>a</a>'],
  [
    '<a href="HTTP://example.com/A">a</a><img src="HTTPS://example.com/A.png">',
    '<a href="http://example.com/A">a</a><img src="https://example.com/A.png">',
  ],
  ['<a href=" java\nscript:alert(1)">a</a>', '<a>a</a>'],
  ['<a href="&#1;javascript:alert(1)">a</a>', '<a>a</a>'],
  ['<a href="java&#9;script&#10;:alert(1)">a</a>', '<a>a</a>'],
  ['<a href="vbscript:a">a</a><a href="file:///a">b</a>', '<a>a</a><a>b</a>'],
  ['<a href=" da\nta:text/html,b">a</a>', '<a>a</a>'],
  [
    '<img src=" https://example.com/a.png\n">',
    '<img src="https://example.com/a.png">',
  ],
  ['<a href="data:text/html,b">a</a>', '<a>a</a>'],
  [
    '<svg><image xlink:href="javascript:a"/></svg>',
    '<svg><image></image></svg>',
  ],
  [
    '<svg><image xlinkhref="javascript:a"/></svg>',
    '<svg><image></image></svg>',
  ],
  ['<svg><a xlinkhref="javascript:a">a</a></svg>', '<svg><a>a</a></svg>'],
  ['<iframe src="a.html"></iframe>a', 'a'],
  ['<x-foo>a</x-foo>', 'a'],
  ['a<!-- b -->', 'a'],
  ['<title>a</title>b', 'b'],
  ['<svg><template><svg></svg></template></svg>a', '<svg></svg>a'],
  ['<template><math><template>a</template></math></template>b', 'b'],
  [
    '<svg><title>a<b onclick="alert(1)">b</b></title></svg>',
    '<svg><title>ab</title></svg>',
  ],
])('sanitizes %s', (html, expected) => {
  expect(sanitizeHtml(html)).toBe(expected);
});

it.each([
  '<svg><script>alert(1)</script><style><img src=x onerror=alert(1)></style></svg>',
  '<svg></p><style><a id="</style><img src=1 onerror=alert(1)>">',
  '<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=alert(1)&gt;">',
  '<form><math><mtext></form><form><mglyph><style></math><img src onerror=alert(1)>',
  '<math><annotation-xml encoding="text/html"><style><img src=x onerror=alert(1)></style></annotation-xml></math>',
  '<svg><foreignObject><iframe srcdoc="<script>alert(1)</script>"></iframe></foreignObject></svg>',
  '<svg><title><style><img src=x onerror=alert(1)></style></title></svg>',
  '<svg><desc><title></title></svg><img src=x onerror=alert(1)></title></desc></svg>',
  '<math><svg><title><img src=x onerror=alert(1)></title></svg></math>',
  '<svg><title>&lt;/title>&lt;/svg>&lt;img src=x onerror=alert(1)></title></svg>',
  '<noscript><p title="</noscript><img src=x onerror=alert(1)>">',
  '<svg><a xlink:href="javascript:alert(1)"><text>x</text></a></svg>',
  '<svg><animate attributeName="href" values="javascript:alert(1)"/></svg>',
  '<math href="javascript:alert(1)"><mi>x</mi></math>',
  '<template><script>alert(1)</script></template>',
  '<textarea><img title="</textarea><img src=x onerror=alert(1)>">',
])('is safe when parsed as HTML again: %s', (html) => {
  const fragment = JSDOM.fragment(sanitizeHtml(html));
  expect(
    fragment.querySelector('script, style, iframe, foreignObject, animate'),
  ).toBeNull();
  for (const element of fragment.querySelectorAll('*')) {
    for (const { name, value } of element.attributes) {
      expect(name).not.toMatch(/^on/v);
      expect(value).not.toMatch(/^\s*javascript:/v);
    }
  }
});
