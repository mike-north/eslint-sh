---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Correct the guide to linting code you don't control so archive wrappers cannot hide scripts in `bin/`. The policy now covers direct children of every `bin/` under `checkout`, including vendored directories, and tarballs are extracted without stripping or moving paths. Keep the input archive outside the job directory so the documented clean flow passes its guard. Also clarify the recipe's guards, renaming `checkout`, a top-level `.git` in a tarball, and names that collide on macOS.
