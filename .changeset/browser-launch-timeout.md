---
"@vivliostyle/cli": patch
---

Count browser startup against `timeout`. The startup wait is no longer cut off after a fixed 30 seconds, and the time it takes is deducted from the time left for typesetting.
