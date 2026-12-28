---
'@vivliostyle/cli': major
---

BREAKING CHANGE: Remove the options that depend on Docker or press-ready: `renderMode`, `preflight`, `preflightOption`, `pressReady`, and `image`, including the `--render-mode`, `--preflight`, `--preflight-option`, `--press-ready`, and `--image` flags.

- If you were using `renderMode: 'docker'`, please run the container image directly, e.g. `docker run --rm -v "$(pwd):/data" ghcr.io/vivliostyle/cli:latest build`. See https://docs.vivliostyle.org/cli/using-container/ for the migration guide and https://github.com/vivliostyle/vivliostyle-cli/issues/823 for the background.
- If you were using `preflight` or `pressReady`, please consider `pdfPostprocess.cmyk` and `pdfPostprocess.pdfx`. They are not drop-in replacements; note that `pdfx` only labels the output and does not convert the content. See https://github.com/vivliostyle/vivliostyle-cli/issues/949 for the background.
