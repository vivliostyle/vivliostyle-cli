---
'@vivliostyle/cli': minor
---

Replace jsdom with parse5 to process HTML. The CLI no longer depends on `@vivliostyle/jsdom`, `@napi-rs/canvas`, and DOMPurify. When retrieving a webbook, stylesheets imported from linked stylesheets are now included in the output, and a missing resource in the entry document is reported without aborting the build

Note the following incompatibilities:

- Cookies are no longer kept while retrieving a webbook. Websites that require cookies, such as those that set a cookie and then redirect, may fail to load
- `<style>` elements in SVG images inside headings are removed from the table of contents. Use presentation attributes such as `fill`, or the `style` attribute, to keep the colors
