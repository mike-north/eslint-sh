# eslint-sh

Shell script parsing and syntax-error reporting for ESLint, with custom-rule authoring over a
typed shell AST.

This is the canonical quickstart for the `eslint-sh` / `@eslint-sh/eslint-plugin` project — start
here regardless of which of the two packages you install.

**Roadmap:** built-in lint rules and shared configs are planned but not implemented yet.

## Installation

```sh
npm install --save-dev eslint-sh
```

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

## `languageOptions` reference

| Option            | Allowed values                                                          | Default    | Effect                                                                                                                                                                                                                                                                                                                     |
| ----------------- | ----------------------------------------------------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dialect`         | `"bash"`, `"posix"`, `"mksh"`, `"bats"`, `"zsh"`                        | `"bash"`   | Selects which shell grammar the parser accepts. Enforcement is partial: some non-dialect constructs are rejected (e.g. bash array literals under `posix`), but others (e.g. `[[ ... ]]`, `let`) are accepted as ordinary commands — see the [per-dialect enforcement table](https://github.com/mike-north/sh-ast/pull/28). |
| `shellVersion`    | A numeric `MAJOR` or `MAJOR.MINOR` string, e.g. `"5"` or `"3.2"`        | unset      | Reserved for the rule layer (e.g. a future bash-3.2 compatibility check); has no effect on parsing today since no rules ship yet.                                                                                                                                                                                          |
| `directivePrefix` | Lowercase, hyphen-separated words, e.g. `"eslint"` or `"shellcheck-sh"` | `"eslint"` | The prefix directive/inline-config comments must start with — e.g. the default recognizes `# eslint-disable-next-line ...`.                                                                                                                                                                                                |

## Troubleshooting

Every worked example below (config, script, and error output) is extracted straight out of this
file and run through a real `eslint` `Linter` in CI — see
`packages/eslint-plugin/test/troubleshooting-examples.test.ts` — so these examples can't drift
from what the plugin actually does.

- **Getting `Parsing error: Unexpected token` or `Unexpected key "dialect"` on shell files.**
  Both errors mean the config object is missing `language: 'sh/sh'` — without it, ESLint doesn't
  route the file through this plugin's language at all, even if `plugins: { sh }` and
  `files` are set correctly. There are two ways this shows up, depending on whether
  `languageOptions` is also present:
  - **No `languageOptions` set:** ESLint falls back to its default JS parser on the shell file,
    which fails on shell syntax with no mention of eslint-sh at all. Given this config:

    ```js
    export default [{ files: ['**/*.sh'], plugins: { sh } }];
    ```

    linting this script:

    ```sh
    if [[ "$1" == "foo" ]]; then echo matched; fi
    ```

    produces:

    ```text
    Parsing error: Unexpected token [
    ```

  - **`languageOptions` is set (e.g. `{ dialect: 'bash' }`) but `language` is not:** ESLint
    validates `languageOptions` against its own built-in JS language schema (since no shell
    `language` was selected to own that key), which doesn't recognize `dialect`. Given this
    config:

    ```js
    export default [{ files: ['**/*.sh'], plugins: { sh }, languageOptions: { dialect: 'bash' } }];
    ```

    linting the same script:

    ```sh
    if [[ "$1" == "foo" ]]; then echo matched; fi
    ```

    throws:

    ```text
    TypeError: Key "languageOptions": Unexpected key "dialect" found.
    ```

  The fix for both is the same one-line addition: set `language: 'sh/sh'` alongside
  `plugins: { sh }` in the config object.

  Neither error can be improved by this plugin: in both cases ESLint's own default
  JavaScript language runs (and either throws or fails to parse) before any of
  `ShellLanguage`'s own hooks are reached — see the doc comment on
  `validateShellLanguageOptions` in `@eslint-sh/eslint-plugin`'s
  `shell-language-options.ts` for the investigation, and the draft proposal asking ESLint
  core to name the missing `language` key itself:
  [`design/upstream/missing-language-diagnostic.md`](../../design/upstream/missing-language-diagnostic.md).

- **A script I believe is valid reports a parse error.** The parser is dialect-sensitive: a
  construct that's valid in one shell grammar may be rejected in another. Given this config:

  ```js
  export default [
    {
      files: ['**/*.sh'],
      plugins: { sh },
      language: 'sh/sh',
      languageOptions: { dialect: 'posix' },
    },
  ];
  ```

  linting this script (a bash array literal):

  ```sh
  arr=(1 2 3)
  ```

  produces:

  ```text
  Parsing error: arrays are a bash/mksh/zsh feature; tried parsing as posix
  ```

  Set `languageOptions.dialect` to match the shell the script is actually written for. Note that
  dialect enforcement is partial by design: some bash-isms — notably `[[ ... ]]` and `let` — are
  not parse errors under `dialect: 'posix'`; they silently parse as ordinary commands instead, so
  a clean `posix` run does not by itself prove a script is POSIX-compliant. See the
  [per-dialect construct enforcement audit](https://github.com/mike-north/sh-ast/pull/28) in
  `sh-ast` for the full accept/reject matrix and rationale.

- **Setting `shellVersion` doesn't change anything.** That's expected today — see the
  `languageOptions` reference table above: `shellVersion` is reserved for a future rule layer and
  has no effect on parsing while no lint rules ship.
- **`# eslint-disable-next-line ...` comments don't seem to do anything.** No lint rules ship yet
  in this release, so there's nothing for a disable comment to suppress until you register a
  custom rule (see the `@eslint-sh/eslint-plugin` README's "Writing your own rules" section). If
  you've registered a custom rule and the directive still isn't recognized, check
  `languageOptions.directivePrefix` — it must match the prefix your comment uses (the default
  `"eslint"` only recognizes `# eslint-disable-next-line ...`, not a custom prefix).

## Status

Thin umbrella re-exporting `@eslint-sh/eslint-plugin`'s plugin object unchanged as this
package's default export — `import sh from "eslint-sh"` and `import sh from "@eslint-sh/eslint-plugin"`
refer to the same object. `@eslint-sh/eslint-plugin` currently ships `ShellLanguage`/
`ShellSourceCode` only; rules and shared configs are not implemented yet. Disable directives /
inline config are implemented and live. No lint rules ship yet, so the rule id in the
troubleshooting section above is illustrative: after you register a custom rule as
`sh/your-rule`, `# eslint-disable-next-line sh/your-rule -- justification` suppresses it on the
following line.

For the plugin's public API reference (types, exports, selector cookbook, and a custom-rule
authoring tutorial), see the `@eslint-sh/eslint-plugin` package's README.
