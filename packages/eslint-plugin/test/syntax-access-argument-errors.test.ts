/**
 * The errors `ShellSourceCode`'s syntax-access and printed-fix helpers throw
 * for arguments they cannot honor, and what each error says. Rule code can
 * pass anything to these helpers, so each documented rejection must surface as
 * the documented error class with a message that names the problem, rather
 * than as an incidental JavaScript error from reading a property of the bad
 * value.
 *
 * - `getIndexFromSyntaxPos` / `getLocFromSyntaxPos`: `TypeError` when `pos` is
 *   not a `SyntaxPos` (an object with a numeric `Offset` and boolean `IsValid`,
 *   `IsRecovered` and `OffsetOverflow`), or when the tree was not built by this
 *   language's parser; `RangeError` naming the three flags when the position
 *   has no exact offset.
 * - `getEditableSyntax` / `getPrintedReplacement`: `TypeError` when `node` has
 *   no original record in this file; when `edited` is not a syntax record, or
 *   is a record that is not a printable root (the message names its type and
 *   the accepted roots); or when the printed output is not valid UTF-8.
 *
 * @see ../src/language/shell-source-code.ts — TSDoc of `getIndexFromSyntaxPos`,
 *   `getEditableSyntax`, `getPrintedReplacement`
 * @see ./syntax-access.test.ts — the conversions themselves
 * @see ./printed-replacement.test.ts — printed fixes end to end
 * @see https://github.com/mike-north/sh-ast/tree/main/packages/sh-ast#editing-and-printing
 */
import { parseWithPositionsSync } from 'sh-ast';
import type { Node, SyntaxPos } from 'sh-ast';
import { describe, expect, it } from 'vitest';
import { ShellSourceCode } from '../src/language/shell-source-code.js';
import { adaptSyntaxFile } from '../src/language/syntax-view.js';
import type { ShellFile, ShellNode } from '../src/language/syntax-view.js';

/** Builds a `ShellSourceCode` for `source` exactly as the language's parser projects it. */
function sourceCodeFor(source: string): ShellSourceCode {
  const parsed = parseWithPositionsSync(source, { KeepComments: true });
  return new ShellSourceCode({
    text: source,
    ast: adaptSyntaxFile(parsed.File, source, parsed.Positions),
  });
}

/**
 * Asserts that `run` throws an instance of `errorClass` whose message is
 * exactly `message`, so an incidental error of the same class (such as reading
 * a property of `null`) cannot pass for the documented rejection.
 */
function expectThrown(
  run: () => unknown,
  errorClass: new (...args: never[]) => Error,
  message: string,
  code: string,
): void {
  let thrown: unknown;
  try {
    run();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(errorClass);
  if (!(thrown instanceof Error)) throw new Error('Expected an Error object');
  expect(thrown.constructor).toBe(errorClass);
  expect((thrown as Error).message).toBe(message);
  expect(thrown).toHaveProperty('code', code);
}

/** A position that names byte 0 exactly: every field present and well-typed. */
const exactPos: SyntaxPos = {
  Offset: 0,
  Line: 1,
  Col: 1,
  IsValid: true,
  IsRecovered: false,
  OffsetOverflow: false,
};

/** `exactPos` without one field, for the "not shaped like a SyntaxPos" cases. */
function without(field: keyof SyntaxPos): SyntaxPos {
  return Object.fromEntries(
    Object.entries(exactPos).filter(([key]) => key !== field),
  ) as unknown as SyntaxPos;
}

describe('syntax positions that are not a SyntaxPos', () => {
  it.each<[string, unknown]>([
    ['null', null],
    ['a position without Offset', without('Offset')],
    ['a position whose Offset is a string', { ...exactPos, Offset: '0' }],
    ['a position without IsValid', without('IsValid')],
    ['a position without IsRecovered', without('IsRecovered')],
    ['a position without OffsetOverflow', without('OffsetOverflow')],
  ])('rejects %s with TypeError', (_, pos) => {
    const sourceCode = sourceCodeFor('echo hi\n');

    expectThrown(
      () => sourceCode.getIndexFromSyntaxPos(pos as SyntaxPos),
      TypeError,
      'expected an sh-ast SyntaxPos',
      'ESLINT_SH_SYNTAX_POSITION',
    );
    expectThrown(
      () => sourceCode.getLocFromSyntaxPos(pos as SyntaxPos),
      TypeError,
      'expected an sh-ast SyntaxPos',
      'ESLINT_SH_SYNTAX_POSITION',
    );
  });

  it('accepts the complete position the cases above are derived from', () => {
    expect(sourceCodeFor('echo hi\n').getIndexFromSyntaxPos(exactPos)).toBe(0);
  });
});

describe('syntax positions without an exact offset', () => {
  it.each<[string, Partial<SyntaxPos>, string]>([
    ['invalid', { IsValid: false }, 'IsValid: false, IsRecovered: false, OffsetOverflow: false'],
    ['recovered', { IsRecovered: true }, 'IsValid: true, IsRecovered: true, OffsetOverflow: false'],
    [
      'overflowed',
      { OffsetOverflow: true },
      'IsValid: true, IsRecovered: false, OffsetOverflow: true',
    ],
  ])('names the flags of a %s position in the RangeError', (_, override, flags) => {
    const sourceCode = sourceCodeFor('echo hi\n');

    expectThrown(
      () => sourceCode.getIndexFromSyntaxPos({ ...exactPos, ...override }),
      RangeError,
      `syntax position has no exact source offset (${flags})`,
      'ESLINT_SH_SOURCE_RANGE',
    );
  });
});

describe('a tree that was not built by this language', () => {
  it('rejects position conversion with a TypeError that says so', () => {
    const ast: ShellFile = {
      type: 'File',
      range: [0, 0],
      loc: { start: { line: 1, column: 1 }, end: { line: 1, column: 1 } },
      last: [],
      name: '',
      stmts: [],
    };
    const sourceCode = new ShellSourceCode({ text: '', ast });

    expectThrown(
      () => sourceCode.getIndexFromSyntaxPos(exactPos),
      TypeError,
      'expected a parsed shell File from this language adapter',
      'ESLINT_SH_FILE_NODE',
    );
  });
});

describe('printed-fix arguments', () => {
  /** The first top-level statement's command: the `CallExpr` view node of `echo hi`. */
  function callExprOf(sourceCode: ShellSourceCode): ShellNode {
    const stmt = sourceCode.ast.stmts[0] as unknown as { cmd: ShellNode };
    return stmt.cmd;
  }

  it('rejects a node that did not come from the parser with a TypeError naming the cases', () => {
    const sourceCode = sourceCodeFor('echo hi\n');

    expectThrown(
      () => sourceCode.getEditableSyntax({ ...callExprOf(sourceCode) }),
      TypeError,
      'expected a view node parsed from this file; auxiliary views, view nodes of other ' +
        'files and objects that did not come from the parser have no original syntax',
      'ESLINT_SH_FOREIGN_VIEW_NODE',
    );
  });

  it.each<[string, unknown]>([
    ['null', null],
    ['a number', 5],
    ['an object without Type', {}],
    ['an object whose Type is not a string', { Type: 5 }],
  ])('rejects %s as the edited record with a TypeError', (_, edited) => {
    const sourceCode = sourceCodeFor('echo hi\n');

    expectThrown(
      () => sourceCode.getPrintedReplacement(callExprOf(sourceCode), edited as Node),
      TypeError,
      'expected an sh-ast syntax record to print',
      'ESLINT_SH_PRINT_ROOT',
    );
  });

  it('rejects a record that is not a printable root with a TypeError naming its type and the accepted roots', () => {
    const sourceCode = sourceCodeFor('echo hi\n');

    expectThrown(
      () => sourceCode.getPrintedReplacement(callExprOf(sourceCode), { Type: 'Redirect' } as Node),
      TypeError,
      'cannot print a Redirect as a fix: printSync accepts File, Stmt, Word, Assign, ' +
        'Command and WordPart roots',
      'ESLINT_SH_PRINT_ROOT',
    );
  });

  it('rejects printed output that is not valid UTF-8 with a TypeError that refuses lossy decoding', () => {
    const sourceCode = sourceCodeFor('echo old\n');
    const [, word] = (callExprOf(sourceCode) as unknown as { args: [ShellNode, ShellNode] }).args;
    const copy = sourceCode.getEditableSyntax(word);
    const part = copy.Type === 'Word' ? copy.Parts?.[0] : undefined;
    if (part?.Type !== 'Lit') {
      throw new Error('expected `old` to be a single literal part');
    }
    // `n`, then 0xC3 (a two-byte UTF-8 lead) followed by `(`, which is not a continuation byte.
    part.Value = new Uint8Array([0x6e, 0xc3, 0x28]);

    expectThrown(
      () => sourceCode.getPrintedReplacement(word, copy),
      TypeError,
      'printSync produced output that is not valid UTF-8; a text fix cannot hold it without ' +
        'lossy decoding',
      'ESLINT_SH_PRINT_ENCODING',
    );
  });
});
