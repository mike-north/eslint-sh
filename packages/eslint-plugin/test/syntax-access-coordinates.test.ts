/**
 * Issue #109, criterion 5: the `SourceCoordinates` index a file's syntax
 * positions are converted with is built once per file and shared with
 * projection. Position conversion is only meaningful against the exact source
 * the parse came from, and building an index per call would also cost a
 * full pass over the source each time.
 *
 * This file replaces the `SourceCoordinates` module with a subclass that
 * counts constructions, then lints one file through a real `Linter` with two
 * in-test rules that convert many positions. It lives apart from
 * `syntax-access.test.ts` because the module mock applies to the whole file.
 *
 * @see https://github.com/mike-north/eslint-sh/issues/109
 */
import type { Rule } from 'eslint';
import { describe, expect, it, vi } from 'vitest';
import type { ShellNode, ShellSourceCode } from '../src/index.js';
import { verifyShell } from './helpers.js';

/** How many `SourceCoordinates` instances have been constructed so far. */
const constructions = vi.hoisted(() => ({ count: 0 }));

vi.mock('../src/language/source-coordinates.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/language/source-coordinates.js')>();
  class CountingSourceCoordinates extends original.SourceCoordinates {
    constructor(source: string) {
      super(source);
      constructions.count += 1;
    }
  }
  return { ...original, SourceCoordinates: CountingSourceCoordinates };
});

describe('criterion 5: one coordinate index per file, shared with projection', () => {
  it('builds SourceCoordinates exactly once while two rules convert many positions', () => {
    const converted: number[] = [];
    const converter = (): Rule.RuleModule => ({
      meta: { type: 'problem', schema: [] },
      create(context) {
        const sourceCode = context.sourceCode as unknown as ShellSourceCode;
        return {
          BinaryCmd(node: Rule.Node) {
            const syntax = sourceCode.getSyntax(node as unknown as ShellNode);
            if (syntax?.Type === 'BinaryCmd') {
              converted.push(sourceCode.getIndexFromSyntaxPos(syntax.OpPos));
              converted.push(sourceCode.getLocFromSyntaxPos(syntax.OpPos).column);
            }
          },
        };
      },
    });
    constructions.count = 0;

    const messages = verifyShell('a && b\nc || d\ne && f\n', {
      plugins: { probe: { rules: { a: converter(), b: converter() } } },
      rules: { 'probe/a': 'error', 'probe/b': 'error' },
    });

    expect(messages).toEqual([]);
    // 3 operators × 2 conversions × 2 rules.
    expect(converted).toHaveLength(12);
    expect(constructions.count).toBe(1);
  });
});
