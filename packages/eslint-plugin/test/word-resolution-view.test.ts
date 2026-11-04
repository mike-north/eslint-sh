/**
 * Analysis of lint words must use their original syntax, not reinterpret the consumer projection.
 *
 * @see https://www.gnu.org/software/bash/manual/html_node/Brace-Expansion.html
 * @see https://github.com/mike-north/sh-ast/issues/38
 */
import type { Rule } from 'eslint';
import type { WordResolution } from 'sh-ast/analyze';
import { describe, expect, it } from 'vitest';
import { resolveWord } from '../src/index.js';
import type { ShellNode } from '../src/index.js';
import { verifyShell } from './helpers.js';

/**
 * Lints `code` with a real ESLint `Linter` and returns the exported
 * `resolveWord` result for the command word of every simple command, so the
 * assertions exercise the lint view a custom rule actually receives.
 */
function resolveCommandWords(code: string): WordResolution[] {
  const results: WordResolution[] = [];
  const capture: Rule.RuleModule = {
    meta: { type: 'problem', schema: [] },
    create() {
      return {
        CallExpr(node: Rule.Node) {
          const args = (node as unknown as { args?: readonly ShellNode[] }).args ?? [];
          const argv0 = args.at(0);
          if (argv0) results.push(resolveWord(argv0, { context: 'command-argument' }));
        },
      };
    },
  };
  const messages = verifyShell(code, {
    plugins: { probe: { rules: { capture } } },
    rules: { 'probe/capture': 'error' },
  });
  expect(messages.filter((m) => m.fatal)).toEqual([]);
  return results;
}

it('rejects a fabricated lint word without associated upstream syntax', () => {
  expect(() =>
    resolveWord({
      type: 'Word',
      range: [0, 0],
      loc: { start: { line: 1, column: 1 }, end: { line: 1, column: 1 } },
      parts: [],
    }),
  ).toThrow('parsed shell Word');
});

describe('brace-expandable command words (sh-ast#38)', () => {
  it('does not report `{rm,-rf,/x}` as the static command text', () => {
    // Bash brace expansion turns this one word into `rm -rf /x`, so its
    // literal source text is not the command that runs.
    expect(resolveCommandWords('{rm,-rf,/x}\n')).toEqual([{ static: false, reason: 'brace' }]);
  });

  it('still resolves a quoted brace word, which the shell does not expand', () => {
    // Bash manual §3.5.1: quoting `{` or `,` inhibits brace expansion.
    expect(resolveCommandWords("'{rm,-rf,/x}'\n")).toEqual([{ static: true, text: '{rm,-rf,/x}' }]);
  });
});
