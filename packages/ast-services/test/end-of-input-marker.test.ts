/**
 * U+0080 in the input. mvdan/sh's reader uses that code point as its internal end-of-input
 * marker, so outside quotes the parser stops there without an error and the tree omits the
 * rest of the file. `format` promises never to lose code or return partial output (the
 * `FormatOptions` and `FormatSyntaxError` TSDoc), and an editor's tree must cover the text it
 * edits, so both reject such input as a syntax error at the first U+0080.
 *
 * Positions are counted by hand. `offset` and `column` are UTF-16 units in the input string;
 * `byteOffset` and the parser's `Col` count UTF-8 bytes, where `é` is two bytes.
 *
 * @see https://pkg.go.dev/unicode/utf8#RuneSelf — the value mvdan/sh's reader treats as end of input
 */
import { ParseError } from 'sh-ast';
import { describe, expect, it } from 'vitest';
import { createEditor, format, FormatSyntaxError } from '../src/index.js';

/** Runs `fn` and returns what it throws, failing the test if it returns normally. */
function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('expected the call to throw');
}

describe('format: U+0080', () => {
  it('throws instead of dropping the code after an unquoted U+0080', () => {
    const error = thrown(() => format('echo a\u0080b\nrm -rf x\n'));
    expect(error).toBeInstanceOf(FormatSyntaxError);
    const syntax = error as FormatSyntaxError;
    expect(syntax.offset).toBe(6);
    expect(syntax.byteOffset).toBe(6);
    expect(syntax.line).toBe(1);
    expect(syntax.column).toBe(7);
    expect(syntax.message).toBe(
      '1:7: the character U+0080 is not supported: the parser reads it as end of input',
    );
  });

  it('throws for U+0080 inside a comment, which would otherwise end the file there', () => {
    const error = thrown(() => format('# note \u0080\nrm -rf x\n')) as FormatSyntaxError;
    expect(error).toBeInstanceOf(FormatSyntaxError);
    expect([error.line, error.column]).toEqual([1, 8]);
  });

  it('reports the first U+0080 in UTF-16 units and bytes after multibyte text on a later line', () => {
    // Line 2 is `é \u0080`: `é` is 1 UTF-16 unit and 2 bytes, so U+0080 sits at UTF-16
    // column 3, line-1 length 8 + `é ` = offset 10, bytes 8 + 3 = 11.
    const error = thrown(() => format('echo hi\né \u0080\u0080\n')) as FormatSyntaxError;
    expect(error).toBeInstanceOf(FormatSyntaxError);
    expect(error.offset).toBe(10);
    expect(error.byteOffset).toBe(11);
    expect(error.line).toBe(2);
    expect(error.column).toBe(3);
    expect(error.message.startsWith('2:4: ')).toBe(true);
  });

  it('names the Filename option in the message', () => {
    const error = thrown(() => format('\u0080', { Filename: 'a.sh' })) as FormatSyntaxError;
    expect(error.filename).toBe('a.sh');
    expect(error.message.startsWith('a.sh:1:1: ')).toBe(true);
  });

  it('still formats U+0081, the next code point, as ordinary text', () => {
    expect(format('echo a\u0081b\nrm x\n')).toBe('echo a\u0081b\nrm x\n');
  });
});

describe('createEditor: U+0080', () => {
  it('throws a ParseError instead of returning a tree that stops at U+0080', () => {
    const error = thrown(() => createEditor('echo a\u0080b\nrm -rf x\n'));
    expect(error).toBeInstanceOf(ParseError);
    expect((error as ParseError).Pos).toEqual({
      Offset: 6,
      Line: 1,
      Col: 7,
      IsValid: true,
      IsRecovered: false,
      OffsetOverflow: false,
    });
  });
});
