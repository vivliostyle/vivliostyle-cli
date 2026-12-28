import { expect, it } from 'vitest';

import { type Issue, validateFixture } from './validate.js';

const issue = (id: string, path: string, message: string): Issue => ({
  id,
  path,
  message: expect.stringContaining(message),
});

// https://github.com/vivliostyle/vivliostyle-cli/issues/998
const invalidItemIds = [
  issue('RSC-005', 'EPUB/content.opf', 'attribute "id" is invalid'),
  issue('RSC-005', 'EPUB/content.opf', 'attribute "idref" is invalid'),
];

// The listed issues are known defects of the output. Remove them once fixed.
it.concurrent.for<{ name: string; issues: Issue[] }>([
  { name: 'single-html', issues: [] },
  { name: 'single-markdown', issues: [] },
  { name: 'multiple-chapters', issues: [] },
  { name: 'cover', issues: [] },
  { name: 'rtl', issues: [] },
  { name: 'webpub-page-list', issues: [] },
  { name: 'filename-leading-digit', issues: invalidItemIds },
  {
    name: 'filename-special-chars',
    issues: [
      ...invalidItemIds,
      // The href of the theme stylesheet is not percent-encoded
      ...['%E6%97%A5%E6%9C%AC%E8%AA%9E', '-hyphen', 'with%20space%25'].map(
        (file) =>
          issue('RSC-020', `EPUB/${file}.xhtml`, '"my theme%.css" is not a'),
      ),
    ],
  },
  {
    name: 'html-embedded-content',
    issues: [
      issue('RSC-008', 'EPUB/manuscript.xhtml', 'audio.mp3" is not declared'),
    ],
  },
  {
    name: 'markdown-syntax',
    issues: [
      // Column alignment of tables, reported for each of `th` and `td`
      issue('RSC-005', 'EPUB/manuscript.xhtml', '"align" not allowed'),
      issue('RSC-005', 'EPUB/manuscript.xhtml', '"align" not allowed'),
      // Math
      issue('RSC-006', 'EPUB/manuscript.xhtml', 'MathJax.js'),
      // Footnotes
      issue('RSC-017', 'EPUB/manuscript.xhtml', '"doc-endnote" role'),
    ],
  },
])('$name', async ({ name, issues }) => {
  expect(await validateFixture(name)).toEqual(issues);
});
