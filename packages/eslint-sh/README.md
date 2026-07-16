# eslint-sh

Lint your shell scripts with ESLint.

## Installation

This package is not yet published. Once it is, install it as a dev dependency:

```sh
npm install --save-dev eslint-sh
```

## Status

**Placeholder only.** This is currently a scaffolding-only release: it exports a single stub
function of its own to prove out the build/lint/typecheck/API-report/test pipeline across the
workspace. It will eventually re-export the `@eslint-sh/eslint-plugin` plugin object, per
`design/PACKAGES.md`. No real shell-linting rules have landed yet.
