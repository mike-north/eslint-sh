/** Exposes the ESLint language, source view, and rule-author helpers as one plugin boundary. */
import type { Plugin } from '@eslint/core';
import { ShellLanguage } from './language/shell-language.js';
import { readPackageVersion } from './version.js';

export { ShellLanguage } from './language/shell-language.js';
export { ShellSourceCode } from './language/shell-source-code.js';
export type {
  NormalizedShellLanguageOptions,
  ShellLanguageOptions,
  ShellLanguageOptionsJSON,
} from './language/shell-language-options.js';

export { resolveWord } from './language/word-resolution.js';
export type { Argv0Resolution } from 'sh-ast/analyze';
export type { ShellFile, ShellNode, ShellComment, ShellPosition } from './language/syntax-view.js';
export type { ShellDialect } from './language/shell-language-options.js';

/**
 * The `@eslint-sh/eslint-plugin` plugin object: `languages.sh` provides
 * `ShellLanguage` / `ShellSourceCode`, selected in a flat config via
 * `language: "sh/sh"` (`namespace: "sh"`). `meta.version` is read from this
 * package's own `package.json` at runtime — never hardcoded (see
 * `version.ts`).
 *
 * The empty `rules` registry lets consumers supply their own rules while
 * sharing parsing, selectors, source coordinates, and directive semantics.
 *
 * Re-exported, unchanged, as the default export of the `eslint-sh` umbrella
 * package: importing this package or the umbrella package both yield the
 * same plugin object.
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
