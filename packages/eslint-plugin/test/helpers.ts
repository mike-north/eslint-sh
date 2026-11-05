import { Linter } from 'eslint';
import type { Linter as LinterNS } from 'eslint';
import type { Plugin } from '@eslint/core';
import shPlugin from '../src/index.js';

/**
 * Options for `verifyShell` (below) — a thin wrapper around a real ESLint 10
 * `Linter` (flat config, `language: "sh/sh"`), used throughout this test
 * suite so every integration test exercises the actual `Linter.verify`
 * contract (real flat config object, real plugin object, real rule
 * definitions) rather than a hand-built approximation of it.
 *
 * @internal
 */
export interface VerifyShellOptions {
  readonly filename?: string;
  readonly languageOptions?: Record<string, unknown>;
  readonly rules?: Record<string, unknown>;
  /** Shared project facts supplied to every enabled rule. */
  readonly settings?: Record<string, unknown>;
  readonly plugins?: Record<string, Plugin>;
  /** Defaults to this package's own plugin; pass the umbrella's default
   * export here to prove the two are interchangeable (criterion 6). */
  readonly plugin?: Plugin;
}

/**
 * @internal
 */
export function verifyShell(
  code: string,
  options: VerifyShellOptions = {},
): LinterNS.LintMessage[] {
  const linter = new Linter();
  const sh = options.plugin ?? shPlugin;
  return linter.verify(
    code,
    {
      files: ['**/*.sh', '**/*.bash'],
      plugins: { sh, ...options.plugins },
      language: 'sh/sh',
      ...(options.languageOptions ? { languageOptions: options.languageOptions } : {}),
      ...(options.rules ? { rules: options.rules } : {}),
      ...(options.settings ? { settings: options.settings } : {}),
    },
    { filename: options.filename ?? 'test.sh' },
  );
}
