/**
 * The exact edit `commentPragma.removeDeclaration` asks the fixer for when a
 * file is nothing but one terminator-less pragma line. That line is the
 * header's first line, so there is no newline before it to take instead: the
 * edit removes exactly the line, `[0, text.length)`, and never reaches before
 * the start of the source. (ESLint clamps fix ranges when applying them, so
 * the applied output alone cannot show this; the requested range can.)
 *
 * @see ../src/declaration-conventions/comment-pragma.ts — TSDoc of
 *   `lineRemovalRange` and `commentPragma`
 * @see https://eslint.org/docs/latest/extend/custom-rules#applying-fixes
 */
import type { RuleTextEdit, RuleTextEditor } from '@eslint/core';
import { describe, expect, it } from 'vitest';
import { commentPragma } from '../src/index.js';
import { sourceCodeFor } from './declaration-convention-harness.js';

/**
 * A fixer whose `removeRange` returns the requested range as the edit, so a
 * test can read exactly which range the convention asked to remove.
 */
const recordingFixer = {
  removeRange: (range: [number, number]): RuleTextEdit => ({ range, text: '' }),
} as unknown as RuleTextEditor;

describe('removing the only name of a file that is a single unterminated pragma', () => {
  it('requests exactly the whole source, starting at offset 0', () => {
    // "# uses: " is 8 units → jq at 8..10; the file is 10 units long.
    const code = '# uses: jq';
    const sourceCode = sourceCodeFor(code);
    const [declared] = commentPragma.declaredCommands(sourceCode);
    expect(declared).toEqual({ kind: 'script', name: 'jq', range: [8, 10] });
    expect(commentPragma.removeDeclaration(sourceCode, declared, recordingFixer)).toEqual({
      range: [0, 10],
      text: '',
    });
  });
});
