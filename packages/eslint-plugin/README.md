# @eslint-sh/eslint-plugin

Shell script parsing and syntax-error reporting for ESLint, with custom-rule authoring over a
typed shell AST. Provides the `ShellLanguage` / `ShellSourceCode` core that lets ESLint parse and
traverse `.sh`/`.bash` files, backed by `sh-ast`.

**Roadmap:** built-in lint rules and shared configs are planned but not implemented yet.

## `languageOptions` reference

| Option            | Allowed values                                                          | Default    | Effect                                                                                                                            |
| ----------------- | ----------------------------------------------------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `dialect`         | `"bash"`, `"posix"`, `"mksh"`, `"bats"`, `"zsh"`                        | `"bash"`   | Selects which shell grammar the parser accepts; parsing a construct outside the chosen dialect produces a parse error.            |
| `shellVersion`    | A numeric `MAJOR` or `MAJOR.MINOR` string, e.g. `"5"` or `"3.2"`        | unset      | Reserved for the rule layer (e.g. a future bash-3.2 compatibility check); has no effect on parsing today since no rules ship yet. |
| `directivePrefix` | Lowercase, hyphen-separated words, e.g. `"eslint"` or `"shellcheck-sh"` | `"eslint"` | The prefix directive/inline-config comments must start with — e.g. the default recognizes `# eslint-disable-next-line ...`.       |

This release reports shell syntax (parse) errors only — no lint rules ship yet, so a "0 problems"
result means the script parsed without a syntax error, not that it is problem-free.

```js
// eslint.config.mjs
import { defineConfig } from 'eslint/config';
import sh from '@eslint-sh/eslint-plugin'; // or the umbrella: import sh from "eslint-sh"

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

`ShellLanguage`/`ShellSourceCode` core, plus the six launch esquery selector classes — see the
[selector cookbook](./docs/selectors.md) (shipped with this package) for ready-made selector
recipes. Rules and shared `configs` are not implemented yet — `plugin.rules` is intentionally
empty here. Disable directives / inline config are implemented and live: all four
`# eslint-disable*` comment forms, unused-directive detection, and `linterOptions.noInlineConfig`
interplay work through ESLint's native machinery. No lint rules ship with this package yet, so the
rule id below is illustrative — but once you register a custom rule of your own, the directives
suppress it: for a rule you've configured as `sh/your-rule`,
`# eslint-disable-next-line sh/your-rule -- justification` suppresses it on the following line.

## Public API

- `plugin` (default export) — `{ meta: { name, version, namespace: "sh" }, languages: { sh:
ShellLanguage }, rules: {} }`. `meta.version` always matches this package's `package.json`.
- `ShellLanguage` — the `@eslint/core` `Language` implementation: `fileType: "text"`,
  `lineStart`/`columnStart: 1`, `nodeTypeKey: "type"`, the bridge's generated `visitorKeys`,
  `validateLanguageOptions`/`normalizeLanguageOptions` for the
  `{dialect, shellVersion, directivePrefix}` schema, `parse`/`createSourceCode`, and
  `matchesSelectorClass` for the six launch esquery selector classes (`:command`, `:loop`,
  `:conditional`, `:expansion`, `:quoted`, `:function` — see the
  [selector cookbook](./docs/selectors.md)).
- `ShellSourceCode` — extends `@eslint/plugin-kit`'s `TextSourceCodeBase`; implements `traverse()`
  (driven by the bridge's `visitorKeys`, yielding two-phase `VisitNodeStep`s), `getParent()`, and
  the disable-directive surface (`getDisableDirectives()`, `getInlineConfigNodes()`,
  `applyInlineConfig()`).
- `ShellLanguageOptions` / `NormalizedShellLanguageOptions` / `ShellLanguageOptionsJSON` — the
  `languageOptions` types (`dialect`, `shellVersion`, `directivePrefix`). `directivePrefix` is the
  prefix directive/inline-config comments must start with — e.g. the default `"eslint"` recognizes
  `# eslint-disable-next-line ...`; consumers who already overload `# eslint-*` comments for
  something else can configure a different prefix (e.g. `directivePrefix: 'shellcheck-sh'`).

Parse failures surface as fatal lint messages at mvdan/sh's real reported position (never a 1:1
placeholder) — see `ShParseError` in `sh-ast`.

## Writing your own rules

Want to write a custom rule against the shell AST? See the [custom-rule
tutorial](./docs/custom-rule-tutorial.md) for a complete, CI-tested walkthrough: a selector from
the cookbook, a full `{ meta, create(context) }` rule module with `context.report`, and the
flat-config wiring to run it. `docs/` ships with this package (see `package.json#files`), so the
tutorial and its example files (`docs/examples/`) are available in every installed copy — not just
on GitHub.
