/**
 * The pack's entry point: a plugin object holding its rules and a shared config.
 *
 * It follows the plugin's own shape: the config registers the pack's plugin object, so the plugin
 * must exist before its configs do. The config carries no `files`, so it inherits the globs of the
 * entry that extends it, and it binds the pack's declaration convention in a single entry.
 */
import shPlugin from '@eslint-sh/eslint-plugin';
import type { ESLint, Linter } from 'eslint';
import { depLinesConvention } from './dep-lines-convention.js';
import { noWorldWritableChmod } from './no-world-writable-chmod.js';
import { preferPosixFunctionSyntax } from './prefer-posix-function-syntax.js';
import { requireRetry } from './require-retry.js';

export { depLinesConvention } from './dep-lines-convention.js';

/** The pack's plugin: its rules under the namespace its users register it as (`pack`). @public */
const pack = {
  meta: { name: 'example-shell-rule-pack', namespace: 'pack' },
  rules: {
    'require-retry': requireRetry,
    'no-world-writable-chmod': noWorldWritableChmod,
    'prefer-posix-function-syntax': preferPosixFunctionSyntax,
  },
  configs: {} as { recommended: Linter.Config },
} satisfies ESLint.Plugin;

pack.configs.recommended = {
  name: 'example-shell-rule-pack/recommended',
  plugins: { sh: shPlugin, pack },
  language: 'sh/sh',
  settings: { sh: { declarationConvention: depLinesConvention } },
  rules: {
    'pack/require-retry': 'error',
    'pack/no-world-writable-chmod': 'error',
    'pack/prefer-posix-function-syntax': 'error',
    'sh/no-undeclared-commands': 'error',
    'sh/no-unused-declarations': 'error',
  },
};

export { pack as default };
