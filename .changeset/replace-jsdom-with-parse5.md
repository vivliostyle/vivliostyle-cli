---
'@vivliostyle/cli': minor
---

Replace jsdom with parse5 to process HTML, which also fixes imported stylesheets being left out and missing resources aborting the build when retrieving a webbook

Note the following incompatibilities:

- Cookies are no longer kept while retrieving a webbook. Websites that require cookies, such as those that set a cookie and then redirect, may fail to load
- `<style>` elements in SVG images inside headings are removed from the table of contents. Use presentation attributes such as `fill`, or the `style` attribute, to keep the colors
- Documents can no longer be retrieved from servers on the ports that the Fetch Standard blocks, such as 5060, 6000, and 6665-6669. Use another port if loading fails with `bad port`
