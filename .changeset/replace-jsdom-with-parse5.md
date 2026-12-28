---
'@vivliostyle/cli': minor
---

Replace jsdom with parse5 to process HTML. The CLI no longer depends on `@vivliostyle/jsdom`, `@napi-rs/canvas`, and DOMPurify. When retrieving a webbook, stylesheets imported from linked stylesheets are now included in the output, and a missing resource in the entry document is reported without aborting the build
