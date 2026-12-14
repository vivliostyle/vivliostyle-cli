---
"@vivliostyle/cli": patch
---

Fix images of tiling patterns, which the browser outputs for a gradient that repeats as a tile, being left out of `pdfPostprocess.replaceImage` and of the image check of `pdfPostprocess.cmyk`.
