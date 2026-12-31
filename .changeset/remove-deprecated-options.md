---
'@vivliostyle/cli': major
---

BREAKING CHANGE: Remove the deprecated config options. Leaving them in a config now causes an error.

- `includeAssets`: use `copyAsset.includes` instead.
- `tocTitle`: use `toc.title` instead.
- `http`: delete it, because the HTTP server is always used.
- `warnUnmapped` of the `cmyk` option: use `ifUnmappedColorsFound` instead. `true` corresponds to `'warn'`, and `false` to `'ignore'`.
- `overrideMap` of the `cmyk` option: use `fallback` instead. Unlike `overrideMap`, it applies only to the colors not covered by `device-cmyk()` or `reserveMap`.
