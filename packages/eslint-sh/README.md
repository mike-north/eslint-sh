# eslint-sh

Shell script parsing and syntax-error reporting for ESLint, with custom-rule authoring over a
typed shell AST.

**Roadmap:** built-in lint rules and shared configs are planned but not implemented yet.

## Installation

This package is not yet published. Once it is, install it as a dev dependency:

```sh
npm install --save-dev eslint-sh
```

## `languageOptions` reference

| Option            | Allowed values                                                          | Default    | Effect                                                                                                                            |
| ----------------- | ----------------------------------------------------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `dialect`         | `"bash"`, `"posix"`, `"mksh"`, `"bats"`, `"zsh"`                        | `"bash"`   | Selects which shell grammar the parser accepts; parsing a construct outside the chosen dialect produces a parse error.            |
| `shellVersion`    | A numeric `MAJOR` or `MAJOR.MINOR` string, e.g. `"5"` or `"3.2"`        | unset      | Reserved for the rule layer (e.g. a future bash-3.2 compatibility check); has no effect on parsing today since no rules ship yet. |
| `directivePrefix` | Lowercase, hyphen-separated words, e.g. `"eslint"` or `"shellcheck-sh"` | `"eslint"` | The prefix directive/inline-config comments must start with — e.g. the default recognizes `# eslint-disable-next-line ...`.       |

## Usage

This release reports shell syntax (parse) errors only — no lint rules ship yet, so a "0 problems"
result means the script parsed without a syntax error, not that it is problem-free.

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
package's default export — `import sh from "eslint-sh"` and `import sh from "@eslint-sh/eslint-plugin"`
refer to the same object. `@eslint-sh/eslint-plugin` currently ships `ShellLanguage`/
`ShellSourceCode` only; rules and shared configs are not implemented yet. Disable directives /
inline config are implemented and live. No lint rules ship yet, so the rule id is illustrative:
after you register a custom rule as `sh/your-rule`,
`# eslint-disable-next-line sh/your-rule -- justification` suppresses it on the following line;
see `@eslint-sh/eslint-plugin`'s README for the full directive surface.
