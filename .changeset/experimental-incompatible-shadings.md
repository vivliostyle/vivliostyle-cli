---
"@vivliostyle/cli": minor
---

Add the experimental `pdfPostprocess.cmyk.experimentalIfIncompatibleShadingsFound` option. When `cmyk` is enabled, shadings outside soft masks, and the soft masks of gradients with opacity, whose color space is neither DeviceCMYK nor DeviceGray are reported as warnings by default.
