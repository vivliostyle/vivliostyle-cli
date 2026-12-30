---
"@vivliostyle/cli": patch
---

Apply the page size of the theme to generated cover pages. A cover page generated from the `cover` option now has the same page size as the other pages when the size is specified in the CSS of the theme instead of the `size` option. The other styles of the theme do not affect the layout of the cover image. This also fixes the page progression of books in vertical writing mode, which became left-to-right when a generated cover page was added.
