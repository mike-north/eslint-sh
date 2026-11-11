/**
 * Criterion 2 of https://github.com/mike-north/eslint-sh/issues/23: real
 * ESLint 10 `Linter.verify()` (via `verifyShell` — a real flat config, real
 * plugin object, real rule definitions, not a hand-built approximation of
 * ESLint's esquery traversal) proves `matchesSelectorClass` is actually
 * wired up end to end: a rule keyed on the bare `:command` class fires on
 * every invocation site, and an esquery attribute selector narrows that down to
 * one matching a specific command name — exactly the
 * `CallExpr[args.0.parts.0.value='jq']`-style selector design/ARCHITECTURE.md
 * calls out as the headline use case.
 *
 * @see design/ARCHITECTURE.md — "SourceCode and Language objects"
 * @see https://eslint.org/docs/latest/extend/selectors — ESLint rule selectors
 */
import { describe, expect, it } from 'vitest';
import { defineShellRule } from '../src/index.js';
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
  it('a rule keyed on the bare ":command" class fires on each invocation', () => {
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

/**
 * Ordinary script outcomes, written independently of the class matcher and
 * analysis. Assignments retain syntax nodes; dynamic command words still
 * invoke commands, even when their runtime names cannot be resolved.
 */
const invocationScript = [
  'FOO=1',
  'FOO=1 jq .',
  'if true; then FOO=1; :; fi',
  '"$tool" café',
  'deploy() { LOCAL=1; FOO=1 jq .; "$tool" file; }',
  'OUT=$(printf result)',
  '',
].join('\n');

/** The objects and reports exposed by one real ESLint traversal. */
interface ISelectorObservation {
  /** Nodes delivered to the requested selector, in visit order. */
  readonly selected: ShNode[];
  /** All call syntax, including assignment-only nodes. */
  readonly calls: ShNode[];
  /** Analysis-owned sites projected into the same lint view. */
  readonly sites: ShNode[];
  /** Reports that verify the selector's source locations. */
  readonly messages: ReturnType<typeof verifyShell>;
}

/** Observes real rule visits and checks the sites against those exact objects. */
function observeSelector(code: string, selector: string): ISelectorObservation {
  const selected: ShNode[] = [];
  const calls: ShNode[] = [];
  const sites: ShNode[] = [];
  const rule = defineShellRule({
    meta: { schema: [], messages: { selected: 'selected' } },
    create(context) {
      return {
        CallExpr(node) {
          calls.push(node);
        },
        [selector](node) {
          selected.push(node);
          context.report({ node, messageId: 'selected' });
        },
        'File:exit'() {
          sites.push(...context.sourceCode.getCommandInventory().commands.map((site) => site.node));
        },
      };
    },
  });
  const messages = verifyShell(code, {
    plugins: { probe: { rules: { probe: rule } } },
    rules: { 'probe/probe': 'error' },
  });
  expect(messages.some((message) => message.fatal)).toBe(false);
  return { selected, calls, sites, messages };
}

/** Reads each observed span without using membership or analysis to predict it. */
function selectedText(code: string, nodes: readonly ShNode[]): string[] {
  return nodes.map((node) => code.slice(...node.range));
}

describe(':command invocation-site contract', () => {
  it('selects the hand-written invocation cases and the exact getCommandSites nodes', () => {
    const { selected, sites } = observeSelector(invocationScript, ':command');
    expect(selectedText(invocationScript, selected)).toEqual([
      'FOO=1 jq .',
      'true',
      ':',
      '"$tool" café',
      'FOO=1 jq .',
      '"$tool" file',
      'printf result',
    ]);
    expect(sites).toHaveLength(selected.length);
    const siteNodes = new Set(sites);
    for (const node of selected) {
      expect(siteNodes.has(node)).toBe(true);
    }
  });

  it('CallExpr still visits assignment-only calls, including one containing a substitution', () => {
    const { calls } = observeSelector(invocationScript, ':command');
    expect(selectedText(invocationScript, calls)).toEqual([
      'FOO=1',
      'FOO=1 jq .',
      'true',
      'FOO=1',
      ':',
      '"$tool" café',
      'LOCAL=1',
      'FOO=1 jq .',
      '"$tool" file',
      'OUT=$(printf result)',
      'printf result',
    ]);
  });

  it.each([
    { selector: ':function :command', expected: ['FOO=1 jq .', '"$tool" file'] },
    { selector: ':conditional :command', expected: ['true', ':'] },
    { selector: ":command[args.0.parts.0.value='jq']", expected: ['FOO=1 jq .', 'FOO=1 jq .'] },
    {
      selector: 'CallExpr:not(:command)',
      expected: ['FOO=1', 'FOO=1', 'LOCAL=1', 'OUT=$(printf result)'],
    },
    {
      selector: ':command:exit',
      expected: [
        'FOO=1 jq .',
        'true',
        ':',
        '"$tool" café',
        'FOO=1 jq .',
        '"$tool" file',
        'printf result',
      ],
    },
  ])('$selector preserves invocation membership when composed', ({ selector, expected }) => {
    const { selected } = observeSelector(invocationScript, selector);
    expect(selectedText(invocationScript, selected)).toEqual(expected);
  });

  it('reports UTF-16 ranges and locations after realistic multibyte output text', () => {
    const code = "printf 'café 🎉'; FOO=1; FOO=1 jq .\n";
    const { selected, messages } = observeSelector(code, ':command');
    expect(selectedText(code, selected)).toEqual(["printf 'café 🎉'", 'FOO=1 jq .']);
    expect(selected.map((node) => node.range)).toEqual([
      [0, 16],
      [25, 35],
    ]);
    expect(selected.map((node) => node.loc)).toEqual([
      { start: { line: 1, column: 1 }, end: { line: 1, column: 17 } },
      { start: { line: 1, column: 26 }, end: { line: 1, column: 36 } },
    ]);
    expect(
      messages.map(({ line, column, endLine, endColumn }) => ({
        line,
        column,
        endLine,
        endColumn,
      })),
    ).toEqual([
      { line: 1, column: 1, endLine: 1, endColumn: 17 },
      { line: 1, column: 26, endLine: 1, endColumn: 36 },
    ]);
  });
});
