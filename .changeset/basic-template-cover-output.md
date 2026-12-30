---
"@vivliostyle/cli": patch
---

Fix images added to the cover page of the `basic` and `basic-ja` templates. The cover page is now output next to its manuscript, so relative paths such as `../assets/image.png` work in the same way as in the other manuscripts.
