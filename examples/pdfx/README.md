# PDF/X-4

An example of PDF output labeled as PDF/X-4 with `pdfPostprocess.pdfx`, together with CMYK colors. PDF/X does not allow Link annotations inside the printed area, so `pdfx` enables `pdfPostprocess.removeLinks` by default. This removes the Link annotations Chromium writes for `<a>` elements.

`ps_cmyk.icc` is used as the output intent profile only so that the example builds as it is; replace it with the profile of the printing condition that the print provider specifies. See `ICC-PROFILES-LICENSE` for its license.
