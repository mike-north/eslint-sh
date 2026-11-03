/**
 * The built-in rule registry (`src/rules/index.ts`) is the single source of
 * the plugin object's `rules` (issue #89 criterion 3), and an empty registry
 * is a valid, working state (criterion 6): the plugin exports `rules: {}` and
 * still parses and lints shell files.
 *
 * @see design/PACKAGES.md — `@eslint-sh/eslint-plugin` plugin object:
 *   `rules: Record<string, RuleModule>`
 */
import { describe, expect, it } from 'vitest';
import plugin from '../src/index.js';
import { rules } from '../src/rules/index.js';
import { verifyShell } from './helpers.js';

describe('rule registry (criterion 3)', () => {
  it('is the plugin object’s rules, not a copy assembled elsewhere', () => {
    expect(plugin.rules).toBe(rules);
  });
});

describe('zero-rule state (criterion 6)', () => {
  it('exports rules: {} while the registry is empty', () => {
    expect(plugin.rules).toEqual({});
  });

  it('still lints a valid shell file cleanly with no rules', () => {
    expect(verifyShell('#!/usr/bin/env bash\necho "hello"\n')).toEqual([]);
  });

  it('still reports shell syntax errors with no rules', () => {
    // `if` without `fi` cannot parse; the language reports it as a fatal message.
    const messages = verifyShell('if true; then\n  echo hi\n');
    expect(messages).toHaveLength(1);
    expect(messages[0]?.fatal).toBe(true);
  });
});
