# @eslint-sh/eslint-plugin

ESLint plugin for shell scripts. Provides the `ShellLanguage` / `ShellSourceCode` core that lets
ESLint parse and traverse `.sh`/`.bash` files, backed by `sh-ast`.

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

`ShellLanguage`/`ShellSourceCode` core, plus the six launch esquery selector classes, per
`design/PACKAGES.md` §`@eslint-sh/eslint-plugin` and `design/ARCHITECTURE.md` §"SourceCode and
Language objects" — see `docs/selectors.md` for the selector cookbook. Rules and shared `configs`
are a later milestone (`design/MILESTONES.md`, M3) — `plugin.rules` is intentionally empty here.
Disable directives / inline config are implemented and live: all four `# eslint-disable*` comment
forms, unused-directive detection, and `linterOptions.noInlineConfig` interplay work through
ESLint's native machinery (`design/ARCHITECTURE.md` §"SourceCode and Language objects"). No lint
rules ship with this package yet, so the rule id below is illustrative — but once you register a
custom rule of your own, the directives suppress it: for a rule you've configured as
`sh/your-rule`, `# eslint-disable-next-line sh/your-rule -- justification` suppresses it on the
following line.

## Public API

- `plugin` (default export) — `{ meta: { name, version, namespace: "sh" }, languages: { sh:
ShellLanguage }, rules: {} }`. `meta.version` always matches this package's `package.json`.
- `ShellLanguage` — the `@eslint/core` `Language` implementation: `fileType: "text"`,
  `lineStart`/`columnStart: 1`, `nodeTypeKey: "type"`, the bridge's generated `visitorKeys`,
  `validateLanguageOptions`/`normalizeLanguageOptions` for the
  `{dialect, shellVersion, directivePrefix}` schema, `parse`/`createSourceCode`, and
  `matchesSelectorClass` for the six launch esquery selector classes (`:command`, `:loop`,
  `:conditional`, `:expansion`, `:quoted`, `:function` — see `docs/selectors.md`).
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
