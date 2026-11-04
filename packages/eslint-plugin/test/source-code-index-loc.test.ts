/**
 * `ShellSourceCode.getLocFromIndex` and `getIndexFromLoc` convert between a
 * UTF-16 index and a one-based location over the whole text, wherever the
 * root node starts. A shell file's root starts at its first statement or
 * comment, and the converters inherited from `@eslint/plugin-kit` measured
 * from there, so leading blank lines and indentation shifted every result
 * (found by the generator fuzzer, `scripts/fuzz`).
 *
 * The fixture starts with two blank lines and an indented statement, holds
 * an astral character and a CRLF line break, and ends with a comment after
 * the last statement. Its indices, counted by hand:
 *
 *   index:  0   1   2 3 4 5 6 7 8  9-10  11  12  13 14 15-18 19  (20 = end)
 *   char:   \n  \n  _ _ e c h o _  😀    \r  \n  #  _  tail  \n
 *   line:   1   2   3 . . . . . .  .     .   .   4  .  .     .   5
 *
 * so line 3 starts at index 2, line 4 at 13 and line 5 (empty) at 20.
 */
import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import shPlugin from '../src/index.js';
import type { ShellSourceCode } from '../src/index.js';

const fixture = '\n\n  echo 😀\r\n# tail\n';

/** The source code ESLint built for `text` with the shell language. */
function sourceCodeOf(text: string): ShellSourceCode {
  const linter = new Linter();
  linter.verify(text, { files: ['**'], plugins: { sh: shPlugin }, language: 'sh/sh' }, 'x.sh');
  return linter.getSourceCode() as unknown as ShellSourceCode;
}

/** Index → location pairs read off the fixture table above. */
const pairs: readonly (readonly [number, { line: number; column: number }])[] = [
  [0, { line: 1, column: 1 }],
  [1, { line: 2, column: 1 }],
  [2, { line: 3, column: 1 }],
  [4, { line: 3, column: 3 }],
  [9, { line: 3, column: 8 }],
  [11, { line: 3, column: 10 }],
  [12, { line: 3, column: 11 }],
  [13, { line: 4, column: 1 }],
  [19, { line: 4, column: 7 }],
  [20, { line: 5, column: 1 }],
];

describe('ShellSourceCode index/location conversion over the whole text', () => {
  const sourceCode = sourceCodeOf(fixture);

  it.each(pairs)('getLocFromIndex(%i) counts from the start of the text', (index, loc) => {
    expect(sourceCode.getLocFromIndex(index)).toEqual(loc);
  });

  it.each(pairs)('getIndexFromLoc inverts getLocFromIndex at index %i', (index, loc) => {
    expect(sourceCode.getIndexFromLoc(loc)).toBe(index);
  });

  it('rejects an index outside the text', () => {
    expect(() => sourceCode.getLocFromIndex(-1)).toThrow(RangeError);
    expect(() => sourceCode.getLocFromIndex(21)).toThrow(RangeError);
    expect(() => sourceCode.getLocFromIndex('3' as unknown as number)).toThrow(TypeError);
  });

  it('rejects a location outside the text or past the end of its line', () => {
    expect(() => sourceCode.getIndexFromLoc({ line: 0, column: 1 })).toThrow(RangeError);
    expect(() => sourceCode.getIndexFromLoc({ line: 6, column: 1 })).toThrow(RangeError);
    // Line 3's last position is its `\n`, column 11.
    expect(() => sourceCode.getIndexFromLoc({ line: 3, column: 12 })).toThrow(RangeError);
    expect(() => sourceCode.getIndexFromLoc({ line: 5, column: 2 })).toThrow(RangeError);
    expect(() => sourceCode.getIndexFromLoc({ line: 3, column: 0 })).toThrow(RangeError);
    expect(() =>
      sourceCode.getIndexFromLoc({ line: '3', column: 1 } as unknown as {
        line: number;
        column: number;
      }),
    ).toThrow(TypeError);
  });

  it('agrees with the root node when the file starts with its first statement', () => {
    const plain = sourceCodeOf('echo 😀\n');
    expect(plain.getLocFromIndex(5)).toEqual({ line: 1, column: 6 });
    expect(plain.getLocFromIndex(8)).toEqual({ line: 2, column: 1 });
    expect(plain.getIndexFromLoc({ line: 1, column: 8 })).toBe(7);
  });
});
