---
"@vivliostyle/cli": patch
---

Apply the page size of the theme to generated cover pages. A cover page generated from the `cover` option now has the same page size as the other pages when the size is specified in the CSS of the theme instead of the `size` option. Only the declarations that determine the page size and the writing mode are extracted from the theme, so the other styles of the theme do not affect the cover page. This also fixes the page progression of books in vertical writing mode, which became left-to-right when a generated cover page was added.
