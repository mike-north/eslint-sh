---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Both packages now declare `engines.node: "^22.13.0 || >=24"`: Node 22.13 or later on the 22 line, or Node 24 and later. This is the range ESLint 10 supports, minus the end-of-life Node 20 line. Package managers now warn when you install on an older Node, or refuse the install under `engine-strict`. Before this, nothing signaled the problem until something failed at run time.
