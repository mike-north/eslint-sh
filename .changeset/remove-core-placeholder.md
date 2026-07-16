---
'eslint-sh': minor
---

Remove the dependency on the now-deleted core placeholder workspace package and replace it with a
minimal placeholder export of `eslint-sh`'s own. `eslint-sh` is unpublished, so this is not a
breaking release; it will eventually re-export the `@eslint-sh/eslint-plugin` plugin object per
`design/PACKAGES.md`.
