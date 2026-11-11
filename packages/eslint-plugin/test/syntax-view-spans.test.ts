/**
 * Span and text details of the lint-view projection that the broader
 * projection tests do not pin:
 *
 * - An auxiliary record (not an upstream `Node`, such as `Slice` or
 *   `Replace`) spans from its earliest child's start to its latest child's
 *   end, whatever order the schema lists those children in.
 * - Only the `\r` of a `\r\n` line terminator is dropped from a node's range
 *   and text. A `\r` that is not followed by `\n` (a file ending in `\r`) and
 *   a `\r` inside single quotes both stay.
 * - Resolving a word that ends a CRLF line but is not static (`$z`) still
 *   reports it as not static, through `resolveWordText` and `getCommandInventory`.
 * - Projection requires a position snapshot object with a `get` method.
 *
 * Offsets are counted by hand from each fixture and written next to it.
 *
 * @see ../src/language/syntax-view.ts — TSDoc of `adaptSyntaxFile`,
 *   `endsBeforeCrlfNewline` and `withoutCrlfCarriageReturn`
 * @see https://github.com/mike-north/eslint-sh/issues/183
 */
import { parseSync, parseWithPositionsSync } from 'sh-ast';
import { describe, expect, it } from 'vitest';
import { ShellSourceCode } from '../src/language/shell-source-code.js';
import { adaptSyntaxFile, walkShell } from '../src/language/syntax-view.js';
import type { ShellFile, ShellNode, ShellNodeOf } from '../src/language/syntax-view.js';

/** Projects `source` exactly as the language's parser does. */
function viewOf(source: string): ShellFile {
  const parsed = parseWithPositionsSync(source, { KeepComments: true });
  return adaptSyntaxFile(parsed.File, source, parsed.Positions);
}

/** Every view node of `type` in `source`'s projection, in walk order. */
function nodesOf(source: string, type: string): ShellNode[] {
  const found: ShellNode[] = [];
  walkShell(viewOf(source), (node) => {
    if (node.type === type) found.push(node);
  });
  return found;
}

describe('auxiliary record spans', () => {
  it('spans a Slice from its offset word to its length word', () => {
    // "echo ${a:1:2}": "$"=5 "{"=6 "a"=7 ":"=8 "1"=9 ":"=10 "2"=11 "}"=12.
    expect(nodesOf('echo ${a:1:2}\n', 'Slice').map((node) => node.range)).toEqual([[9, 12]]);
  });

  it('spans a Replace from its pattern word to its replacement word', () => {
    // "echo ${a/b/c}": "$"=5 "{"=6 "a"=7 "/"=8 "b"=9 "/"=10 "c"=11 "}"=12.
    expect(nodesOf('echo ${a/b/c}\n', 'Replace').map((node) => node.range)).toEqual([[9, 12]]);
  });
});

describe('carriage returns that are not a CRLF terminator', () => {
  it('keeps a final `\\r` with no `\\n` after it in a comment range and text', () => {
    // "#"=0 " "=1 "h"=2 "i"=3 "\r"=4, EOF=5.
    const [comment] = nodesOf('# hi\r', 'Comment') as ShellNodeOf<'Comment'>[];
    expect([comment.range, comment.text]).toEqual([[0, 5], ' hi\r']);
  });

  it('keeps a `\\r` inside single quotes in the quoted value', () => {
    // "echo"=0..3 " "=4 "'"=5 "a"=6 "\r"=7 "'"=8, then "\n".
    const [quoted] = nodesOf("echo 'a\r'\n", 'SglQuoted') as ShellNodeOf<'SglQuoted'>[];
    expect([quoted.range, quoted.value]).toEqual([[5, 9], 'a\r']);
  });
});

describe('a non-static word that ends a CRLF line', () => {
  const source = 'ls $z\r\n';
  const sourceCode = new ShellSourceCode({ text: source, ast: viewOf(source) });

  it('resolves to no static text', () => {
    const stmt = sourceCode.ast.stmts[0] as unknown as { cmd: ShellNodeOf<'CallExpr'> };
    expect(sourceCode.resolveWordText(stmt.cmd.args[1])).toBeNull();
  });

  it('is a non-static expansion in its command site argv', () => {
    expect(sourceCode.getCommandInventory().commands.map((site) => site.argv)).toEqual([
      [
        { static: true, text: 'ls' },
        { static: false, reason: 'expansion' },
      ],
    ]);
  });
});

describe('the position snapshot argument', () => {
  it.each([
    ['null', null],
    ['an object without get', {}],
  ])('rejects %s as not a source position snapshot', (_label, positions) => {
    const source = 'echo target\n';
    expect(() => {
      Reflect.apply(adaptSyntaxFile, undefined, [parseSync(source), source, positions]);
    }).toThrow('shell view requires a source position snapshot');
  });
});
