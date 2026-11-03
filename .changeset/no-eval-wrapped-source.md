---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

`sh/no-eval` now checks `source` and `.` behind transparent wrappers. `command source "$p"` and `builtin . "$p"` report their dynamic path exactly as `source "$p"` does, while `command source ./static.sh` stays clean.
