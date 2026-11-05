---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Correct the guide to linting code you don't control for tarballs that wrap their files in one directory, as forge archives do. Unpacked as the guide said, such a tarball moved a committed `bin/` out of reach of the policy's `checkout/bin/?*`, so a script there with no shell shebang passed both the lint and the check. The guide now gives a step that works out where the code starts from what was unpacked, renames rather than discarding anything, and stops when it can't tell, and its check exits 2 on a checkout holding one directory and nothing else. Also corrects several smaller statements about the recipe's guards, renaming `checkout`, a top-level `.git` in a tarball, and names that collide on macOS.
