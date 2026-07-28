import type { Plugin } from '@eslint/core';
import { resolveWord as shAstResolveWord } from 'sh-ast/analyze';
import { ShellLanguage } from './language/shell-language.js';
import { readPackageVersion } from './version.js';

export { ShellLanguage } from './language/shell-language.js';
export { ShellSourceCode } from './language/shell-source-code.js';
export type {
  NormalizedShellLanguageOptions,
  ShellLanguageOptions,
  ShellLanguageOptionsJSON,
} from './language/shell-language-options.js';

/**
 * Re-exported from `sh-ast/analyze` so a project that installs only
 * `@eslint-sh/eslint-plugin` can write custom rules that resolve static
 * shell words (e.g. `docs/custom-rule-tutorial.md`'s `no-rm-rf` example)
 * without a separate `sh-ast` install or relying on npm hoisting to make
 * `sh-ast` resolvable from the consumer's own `node_modules`. Declared
 * locally (instead of a bare re-export statement) so API Extractor
 * attaches this doc comment and its public release tag to the committed
 * api-report instead of emitting it as an untagged export.
 *
 * @public
 */
export const resolveWord = shAstResolveWord;

/**
 * The `@eslint-sh/eslint-plugin` plugin object (design/PACKAGES.md,
 * `@eslint-sh/eslint-plugin`): `languages.sh` provides `ShellLanguage` /
 * `ShellSourceCode` (design/ARCHITECTURE.md, "SourceCode and Language
 * objects"), selected in a flat config via `language: "sh/sh"`
 * (`namespace: "sh"`). `meta.version` is read from this package's own
 * `package.json` at runtime — never hardcoded (see `version.ts`).
 *
 * `rules` is empty at this milestone (M2 — `ShellLanguage`/`ShellSourceCode`
 * core, plus the six launch esquery selector classes); rules and shared
 * `configs` are Milestone 3 (design/MILESTONES.md). Adding them later is
 * additive, not a breaking change to this object's shape.
 *
 * Re-exported, unchanged, as the default export of the `eslint-sh` umbrella
 * package (design/PACKAGES.md's Naming decision): importing this package or
 * the umbrella package both yield the same plugin object.
 */
export default {
  meta: {
    name: '@eslint-sh/eslint-plugin',
    version: readPackageVersion(),
    namespace: 'sh',
  },
  languages: {
    sh: new ShellLanguage(),
  },
  rules: {},
} satisfies Plugin;
