---
'eslint-sh': minor
---

Remove the dependency on the `@eslint-sh/core` placeholder package (now deleted) and replace it
with a minimal placeholder export of `eslint-sh`'s own. `eslint-sh` is unpublished, so this is
not a breaking release; it will eventually re-export the `eslint-plugin-sh` plugin object per
`design/PACKAGES.md`.
