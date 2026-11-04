/**
 * Rule membership and severities of the shipped presets
 * (https://github.com/mike-north/eslint-sh/issues/101, criteria 1 and 2).
 *
 * Every expected record below is written by hand from the issue's acceptance
 * criteria and the rule catalog's severity notes, never read back from the
 * implementation:
 *
 * - `recommended` enables `require-strict-mode`, `require-shebang`,
 *   `no-eval`, `no-secret-flags` and `quote-expansions`; `no-secret-flags`
 *   is `warn` ("warn severity in `recommended`, error in `agent-authored`"),
 *   and so is `quote-expansions` ("the `recommended` config keeps it at
 *   warn"; issue #155 names `agent-authored: error`). The catalog names no
 *   severity for the other three, so they take ESLint's conventional
 *   `error` for a recommended rule.
 * - `agent-authored` is a superset of `recommended` "plus contract rules at
 *   error severity", with `no-secret-flags` raised to `error`.
 *
 * @see ../../../design/RULES.md — the catalog table's Configs column and the
 *   `no-secret-flags` severity note
 * @see https://eslint.org/docs/latest/use/configure/rules#rule-severities
 */
import { describe, expect, it } from 'vitest';
import sh from '../src/index.js';

const EXPECTED_RECOMMENDED_RULES = {
  'sh/require-strict-mode': 'error',
  'sh/require-shebang': 'error',
  'sh/no-eval': 'error',
  'sh/no-secret-flags': 'warn',
  'sh/no-unchecked-cd': 'error',
  'sh/compat/shebang-matches-dialect': 'error',
  'sh/quote-expansions': 'warn',
};

const EXPECTED_AGENT_AUTHORED_RULES = {
  'sh/require-strict-mode': 'error',
  'sh/require-shebang': 'error',
  'sh/no-eval': 'error',
  'sh/no-secret-flags': 'error',
  'sh/no-unchecked-cd': 'error',
  'sh/compat/shebang-matches-dialect': 'error',
  'sh/quote-expansions': 'error',
  'sh/no-dynamic-invocation': 'error',
  'sh/no-secret-env-reads': 'error',
  'sh/no-undeclared-commands': 'error',
  'sh/no-unused-declarations': 'error',
  'sh/require-network-wrapper': 'error',
  'sh/prefer-local': 'error',
  'sh/no-masked-exit-status': 'error',
  'sh/max-script-complexity': 'error',
  'sh/require-tty-guard': 'error',
};

describe('sh.configs.recommended membership (criterion 1)', () => {
  it('enables exactly require-strict-mode, require-shebang, no-eval, no-secret-flags, no-unchecked-cd, compat/shebang-matches-dialect and quote-expansions', () => {
    expect(sh.configs.recommended.rules).toEqual(EXPECTED_RECOMMENDED_RULES);
  });

  it('keeps no-secret-flags at warn', () => {
    expect(sh.configs.recommended.rules?.['sh/no-secret-flags']).toBe('warn');
  });

  it('keeps quote-expansions at warn', () => {
    expect(sh.configs.recommended.rules?.['sh/quote-expansions']).toBe('warn');
  });

  it('enables none of the contract rules', () => {
    const rules = sh.configs.recommended.rules ?? {};
    for (const contractRule of [
      'sh/no-dynamic-invocation',
      'sh/no-masked-exit-status',
      'sh/no-undeclared-commands',
      'sh/no-unused-declarations',
      'sh/require-network-wrapper',
      'sh/max-script-complexity',
      'sh/require-tty-guard',
    ]) {
      expect(rules, contractRule).not.toHaveProperty(contractRule);
    }
  });
});

describe("sh.configs['agent-authored'] membership (criterion 2)", () => {
  const agentAuthored = sh.configs['agent-authored'];

  it('enables every recommended rule plus the contract rules, all at error', () => {
    expect(agentAuthored.rules).toEqual(EXPECTED_AGENT_AUTHORED_RULES);
  });

  it('is a superset of recommended', () => {
    const recommendedNames = Object.keys(sh.configs.recommended.rules ?? {});
    expect(Object.keys(agentAuthored.rules ?? {})).toEqual(
      expect.arrayContaining(recommendedNames),
    );
  });

  it('raises no-secret-flags to error', () => {
    expect(agentAuthored.rules?.['sh/no-secret-flags']).toBe('error');
  });

  it('raises quote-expansions to error', () => {
    expect(agentAuthored.rules?.['sh/quote-expansions']).toBe('error');
  });
});

describe("sh.configs['agent-authored'] shape (the files-less preset shape)", () => {
  const agentAuthored = sh.configs['agent-authored'];

  it('is a single object with exactly the keys name, plugins, language, rules', () => {
    expect(Array.isArray(agentAuthored)).toBe(false);
    expect(Object.keys(agentAuthored).sort()).toEqual(['language', 'name', 'plugins', 'rules']);
  });

  it("is named 'sh/agent-authored', selects language 'sh/sh' and registers this plugin as sh", () => {
    expect(agentAuthored.name).toBe('sh/agent-authored');
    expect(agentAuthored.language).toBe('sh/sh');
    expect(Object.keys(agentAuthored.plugins ?? {})).toEqual(['sh']);
    expect(agentAuthored.plugins?.sh).toBe(sh);
  });

  it('carries no files, ignores or languageOptions', () => {
    expect(agentAuthored).not.toHaveProperty('files');
    expect(agentAuthored).not.toHaveProperty('ignores');
    expect(agentAuthored).not.toHaveProperty('languageOptions');
  });

  it('does not share its rules record with recommended', () => {
    // A user who edits one preset's `rules` in place must not silently edit the other.
    expect(agentAuthored.rules).not.toBe(sh.configs.recommended.rules);
  });
});
