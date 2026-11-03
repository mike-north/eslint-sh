/**
 * The built-in rule registry (`src/rules/index.ts`) is the single source of
 * the plugin object's `rules` (issue #89 criterion 3), and registered rules
 * are inert until configured (criterion 6): with no rules turned on, the
 * plugin still parses and lints shell files and reports only syntax errors.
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

describe('registered rules', () => {
  it('ships each built-in rule under its registry name', () => {
    // Other rules may be registered too; this checks membership, not the exact key set.
    expect(plugin.rules).toHaveProperty('require-shebang');
  });
});

describe('no rules configured (criterion 6)', () => {
  it('still lints a valid shell file cleanly with no rules configured', () => {
    expect(verifyShell('#!/usr/bin/env bash\necho "hello"\n')).toEqual([]);
  });

  it('still reports shell syntax errors with no rules configured', () => {
    // `if` without `fi` cannot parse; the language reports it as a fatal message.
    const messages = verifyShell('if true; then\n  echo hi\n');
    expect(messages).toHaveLength(1);
    expect(messages[0]?.fatal).toBe(true);
  });
});
