---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Require ESLint 10.2.0 or newer. The `eslint` peer dependency is now `^10.2.0` (was `^10.0.0`). ESLint 10.2.0 is the first release that checks a rule's `meta.languages`, which is what turns a shell config missing `language: 'sh/sh'` into a clear configuration error. ESLint 10.0 and 10.1 ignore that key, so a `.sh` file gets a misleading JavaScript `Parsing error` instead. Upgrade ESLint to 10.2 or later before you update.
