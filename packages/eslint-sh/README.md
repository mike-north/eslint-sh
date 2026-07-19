# eslint-sh

Lint your shell scripts with ESLint.

## Installation

This package is not yet published. Once it is, install it as a dev dependency:

```sh
npm install --save-dev eslint-sh
```

## Usage

```js
// eslint.config.mjs
import { defineConfig } from 'eslint/config';
import sh from 'eslint-sh'; // equivalent to: import sh from '@eslint-sh/eslint-plugin'

export default defineConfig([
  {
    files: ['**/*.sh', '**/*.bash'],
    plugins: { sh },
    language: 'sh/sh',
    languageOptions: { dialect: 'bash', shellVersion: '3.2' },
  },
]);
```

## Status

Thin umbrella re-exporting `@eslint-sh/eslint-plugin`'s plugin object unchanged as this
package's default export, per `design/PACKAGES.md`'s Naming decision — `import sh from
"eslint-sh"` and `import sh from "@eslint-sh/eslint-plugin"` refer to the same object.
`@eslint-sh/eslint-plugin` currently ships `ShellLanguage`/`ShellSourceCode` only; rules and
shared configs are a later milestone (`design/MILESTONES.md`, M3). Disable directives / inline
config are implemented and live. No lint rules ship yet, so the rule id is illustrative: after
you register a custom rule as `sh/your-rule`, `# eslint-disable-next-line sh/your-rule -- justification`
suppresses it on the following line; see `@eslint-sh/eslint-plugin`'s README for the full
directive surface.
