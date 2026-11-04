/**
 * `ShellSourceCode#getPrintedReplacement` appends a `;` only when both the
 * replaced node and the printed root are statements. Its TSDoc: "A `Stmt` root
 * is adjusted so its text matches `node.range` … When `node` is a statement
 * whose range ends in its `;` or `&` terminator, upstream prints the statement
 * without a `;`, so a `;` is appended". Any other pairing prints the root
 * as-is into `node.range`:
 *
 * - a `Command` root replacing a terminated statement is not adjusted (only a
 *   `Stmt` root is), so its text has no `;`;
 * - a `Stmt` root replacing a `Command` node is not replacing a statement, so
 *   no `;` is appended either (upstream prints a `Stmt` without its `;`).
 *
 * In `a; b`, the first statement spans `a;` ([0, 2)) and its command spans
 * `a` ([0, 1)).
 *
 * @see ../src/language/shell-source-code.ts — `getPrintedReplacement`
 * @see ./printed-replacement.test.ts — statement roots replacing statements
 * @see https://github.com/mike-north/sh-ast/tree/main/packages/sh-ast#editing-and-printing
 */
import { parseWithPositionsSync } from 'sh-ast';
import { describe, expect, it } from 'vitest';
import { ShellSourceCode } from '../src/language/shell-source-code.js';
import { adaptSyntaxFile } from '../src/language/syntax-view.js';
import type { ShellNode } from '../src/language/syntax-view.js';

/** The source code of `a; b` and its first statement and that statement's command. */
function firstStatementOfTwo(): {
  sourceCode: ShellSourceCode;
  stmt: ShellNode;
  command: ShellNode;
} {
  const source = 'a; b\n';
  const parsed = parseWithPositionsSync(source, { KeepComments: true });
  const sourceCode = new ShellSourceCode({
    text: source,
    ast: adaptSyntaxFile(parsed.File, source, parsed.Positions),
  });
  const [stmt] = sourceCode.ast.stmts;
  return { sourceCode, stmt, command: (stmt as unknown as { cmd: ShellNode }).cmd };
}

describe('getPrintedReplacement root kinds', () => {
  it('prints a command root into a terminated statement range without appending ";"', () => {
    const { sourceCode, stmt, command } = firstStatementOfTwo();

    expect(sourceCode.getPrintedReplacement(stmt, sourceCode.getEditableSyntax(command))).toEqual({
      range: [0, 2],
      text: 'a',
    });
  });

  it('prints a statement root into a command range without appending ";"', () => {
    const { sourceCode, stmt, command } = firstStatementOfTwo();

    expect(sourceCode.getPrintedReplacement(command, sourceCode.getEditableSyntax(stmt))).toEqual({
      range: [0, 1],
      text: 'a',
    });
  });

  it('appends ";" when a statement root replaces a terminated statement', () => {
    const { sourceCode, stmt } = firstStatementOfTwo();

    expect(sourceCode.getPrintedReplacement(stmt, sourceCode.getEditableSyntax(stmt))).toEqual({
      range: [0, 2],
      text: 'a;',
    });
  });
});
