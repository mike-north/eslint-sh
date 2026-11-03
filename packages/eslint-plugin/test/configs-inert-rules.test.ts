/**
 * The `*` rules of `agent-authored` are on but silent until configured
 * (https://github.com/mike-north/eslint-sh/issues/101, criterion 3).
 *
 * The rule catalog marks `no-undeclared-commands`, `no-unused-declarations`
 * and `require-network-wrapper` "inert until the consumer supplies
 * configuration (convention or wrapper name)". The fixture below is built so
 * each of the three would report once bound: it runs undeclared external
 * commands (`curl`, `yq`, `git`), declares one it never runs (`jq`, in a
 * `# uses:` pragma), and calls network commands (`curl`, `git clone`) without
 * a wrapper. Linted under `agent-authored` with nothing bound, it gets no
 * finding from any of them. A control lints the same fixture with a
 * convention and wrapper bound and expects each rule to report, which proves
 * the silence comes from the missing binding and not from a fixture the rules
 * would ignore anyway.
 *
 * @see ../../../design/RULES.md — the catalog's `*` footnote
 * @see ../docs/declaration-conventions.md
 * @see ../docs/rules/require-network-wrapper.md
 */
import { Linter } from 'eslint';
import { defineConfig } from 'eslint/config';
import { describe, expect, it } from 'vitest';
import shPlugin, { commentPragma } from '../src/index.js';

const sh = String.raw;

/** Clean for every non-inert `agent-authored` rule: shebang, strict mode, static commands. */
const FIXTURE = sh`#!/usr/bin/env bash
# uses: jq
set -euo pipefail
curl -fsS https://example.com/data.json | yq .
git clone https://example.com/repo.git
`;

const INERT_RULES = [
  'sh/no-undeclared-commands',
  'sh/no-unused-declarations',
  'sh/require-network-wrapper',
] as const;

function lint(extra: Parameters<typeof defineConfig>[0] = {}) {
  return new Linter().verify(
    FIXTURE,
    defineConfig([{ files: ['**/*.sh'], extends: [shPlugin.configs['agent-authored']] }, extra]),
    { filename: 'fetch.sh' },
  );
}

describe('agent-authored inert rules (criterion 3)', () => {
  it('enables all three inert rules', () => {
    for (const rule of INERT_RULES) {
      expect(shPlugin.configs['agent-authored'].rules, rule).toHaveProperty(rule, 'error');
    }
  });

  it('reports nothing from the three inert rules when no convention or wrapper is bound', () => {
    const messages = lint();

    expect(messages.filter((m) => INERT_RULES.some((rule) => rule === m.ruleId))).toEqual([]);
    // Nothing else fires either: the fixture is clean for the rest of the preset,
    // so a parse failure or a stray report would show up here.
    expect(messages).toEqual([]);
  });

  it('control: with a convention and wrapper bound, each of the three reports on the same fixture', () => {
    const messages = lint({
      files: ['**/*.sh'],
      settings: { sh: { declarationConvention: commentPragma } },
      rules: { 'sh/require-network-wrapper': ['error', { wrapper: 'with-retry' }] },
    });

    const byRule = (rule: string) =>
      messages.filter((m) => m.ruleId === rule).map((m) => [m.line, m.column]);

    // `curl` (4:1), `yq` (4:43) and `git` (5:1) are used but not declared.
    expect(byRule('sh/no-undeclared-commands')).toEqual([
      [4, 1],
      [4, 43],
      [5, 1],
    ]);
    // `jq` is declared on line 2 (after `# uses: `) and never run.
    expect(byRule('sh/no-unused-declarations')).toEqual([[2, 9]]);
    // `curl` and `git clone` run without `with-retry`.
    expect(byRule('sh/require-network-wrapper')).toEqual([
      [4, 1],
      [5, 1],
    ]);
  });
});
