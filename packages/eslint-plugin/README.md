# @eslint-sh/eslint-plugin

ESLint plugin for shell scripts. Provides the `ShellLanguage` / `ShellSourceCode` core that lets
ESLint parse and traverse `.sh`/`.bash` files, backed by `@eslint-sh/bridge`.

```js
// eslint.config.js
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
Disable directives / inline config are also out of scope for this milestone; see the design docs
for status.

## Public API

- `plugin` (default export) — `{ meta: { name, version, namespace: "sh" }, languages: { sh:
ShellLanguage }, rules: {} }`. `meta.version` always matches this package's `package.json`.
- `ShellLanguage` — the `@eslint/core` `Language` implementation: `fileType: "text"`,
  `lineStart`/`columnStart: 1`, `nodeTypeKey: "type"`, the bridge's generated `visitorKeys`,
  `validateLanguageOptions`/`normalizeLanguageOptions` for the `{dialect, shellVersion}` schema,
  `parse`/`createSourceCode`, and `matchesSelectorClass` for the six launch esquery selector
  classes (`:command`, `:loop`, `:conditional`, `:expansion`, `:quoted`, `:function` — see
  `docs/selectors.md`).
- `ShellSourceCode` — extends `@eslint/plugin-kit`'s `TextSourceCodeBase`; implements `traverse()`
  (driven by the bridge's `visitorKeys`, yielding two-phase `VisitNodeStep`s) and `getParent()`.
- `ShellLanguageOptions` / `NormalizedShellLanguageOptions` / `ShellLanguageOptionsJSON` — the
  `languageOptions` types (`dialect`, `shellVersion`).

Parse failures surface as fatal lint messages at mvdan/sh's real reported position (never a 1:1
placeholder) — see `ShParseError` in `@eslint-sh/bridge`.
