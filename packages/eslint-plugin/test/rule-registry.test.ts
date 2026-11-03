/**
 * The built-in rule registry (`src/rules/index.ts`) is the single source of
 * the plugin object's `rules` (issue #89 criterion 3), each built-in rule is
 * registered under its rule name, and a config that enables no rule is still
 * a valid, working state (criterion 6): the plugin parses and lints shell
 * files with no rule turned on.
 *
 * @see design/PACKAGES.md — `@eslint-sh/eslint-plugin` plugin object:
 *   `rules: Record<string, RuleModule>`
 */
import { describe, expect, it } from 'vitest';
import plugin from '../src/index.js';
import { rules } from '../src/rules/index.js';
import { requireStrictMode } from '../src/rules/require-strict-mode.js';
import { verifyShell } from './helpers.js';

describe('rule registry (criterion 3)', () => {
  it('is the plugin object’s rules, not a copy assembled elsewhere', () => {
    expect(plugin.rules).toBe(rules);
  });
});

describe('registered rules', () => {
  it('registers sh/require-strict-mode under its rule name', () => {
    // Other built-in rules may be registered alongside it; only this entry is asserted.
    expect(plugin.rules['require-strict-mode']).toBe(requireStrictMode);
  });
});

describe('zero-rule state (criterion 6)', () => {
  it('still lints a valid shell file cleanly when no rule is enabled', () => {
    expect(verifyShell('#!/usr/bin/env bash\necho "hello"\n')).toEqual([]);
  });

  it('still reports shell syntax errors when no rule is enabled', () => {
    // `if` without `fi` cannot parse; the language reports it as a fatal message.
    const messages = verifyShell('if true; then\n  echo hi\n');
    expect(messages).toHaveLength(1);
    expect(messages[0]?.fatal).toBe(true);
  });
});
