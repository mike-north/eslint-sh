/**
 * Criterion 2 of https://github.com/mike-north/eslint-sh/issues/23: real
 * ESLint 10 `Linter.verify()` (via `verifyShell` — a real flat config, real
 * plugin object, real rule definitions, not a hand-built approximation of
 * ESLint's esquery traversal) proves `matchesSelectorClass` is actually
 * wired up end to end: a rule keyed on the bare `:command` class fires on
 * every `CallExpr`, and an esquery attribute selector narrows that down to
 * one matching a specific command name — exactly the
 * `CallExpr[args.0.parts.0.value='jq']`-style selector design/ARCHITECTURE.md
 * calls out as the headline use case.
 *
 * @see design/ARCHITECTURE.md — "SourceCode and Language objects"
 * @see https://eslint.org/docs/latest/extend/selectors — ESLint rule selectors
 */
import { describe, expect, it } from 'vitest';
import type { ShellNode as ShNode } from '../src/index.js';
import { verifyShell } from './helpers.js';

const fixture = `jq '.' file.json\necho not-jq\n`;

function reportingRule(selector: string) {
  return {
    create(context: { report: (descriptor: { node: ShNode; message: string }) => void }) {
      return {
        [selector](node: ShNode) {
          context.report({ node, message: `matched:${selector}` });
        },
      };
    },
  };
}

describe('real ESLint 10 Linter.verify — matchesSelectorClass (criterion 2)', () => {
  it('a rule keyed on the bare ":command" class fires on every CallExpr', () => {
    const messages = verifyShell(fixture, {
      plugins: { probe: { rules: { 'command-probe': reportingRule(':command') } } },
      rules: { 'probe/command-probe': 'error' },
    });

    expect(messages.some((m) => m.fatal)).toBe(false);
    // Two CallExpr nodes in the fixture: `jq '.' file.json` and `echo not-jq`.
    expect(messages).toHaveLength(2);
    expect(messages.every((m) => m.message === 'matched::command')).toBe(true);
  });

  it("an esquery attribute selector narrows :command's CallExpr match down to the jq call by name", () => {
    const selector = "CallExpr[args.0.parts.0.value='jq']";
    const messages = verifyShell(fixture, {
      plugins: { probe: { rules: { 'jq-probe': reportingRule(selector) } } },
      rules: { 'probe/jq-probe': 'error' },
    });

    expect(messages.some((m) => m.fatal)).toBe(false);
    // Only the `jq` call matches — not the `echo` call, even though both
    // are CallExpr nodes matched generically by ":command" above.
    expect(messages).toHaveLength(1);
    expect(messages[0]?.message).toBe(`matched:${selector}`);
  });

  it('negative: the attribute selector does not fire when no CallExpr has that command name', () => {
    const selector = "CallExpr[args.0.parts.0.value='jq']";
    const messages = verifyShell('echo not-jq\n', {
      plugins: { probe: { rules: { 'jq-probe': reportingRule(selector) } } },
      rules: { 'probe/jq-probe': 'error' },
    });

    expect(messages.some((m) => m.fatal)).toBe(false);
    expect(messages).toHaveLength(0);
  });
});
