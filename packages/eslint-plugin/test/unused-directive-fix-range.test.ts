/**
 * The range a disable directive reports as its backing node, which is what
 * ESLint core replaces with a single space when it autofixes an unused
 * directive. A directive alone on its line is widened forward over the line
 * terminator after it, except when the previous physical line ends in an
 * unescaped line-continuation backslash (an odd run of trailing `\`): then the
 * directive's line continues that logical line and its terminator must stay.
 *
 * These cases pin the continuation check itself on inputs the end-to-end fix
 * tests do not cover: a CRLF-terminated continuation line, a continuation
 * backslash at the very first byte of the file, and an escaped (even) run of
 * backslashes, which is literal text rather than a continuation (Bash §3.1.2.1:
 * a backslash that is not quoted preserves the next character, and a
 * backslash-newline pair is a line continuation).
 *
 * Ranges are half-open and counted by hand from each fixture; `# eslint-disable-next-line
 * probe/noop` is 37 UTF-16 code units long.
 *
 * @see ../src/language/shell-source-code.ts — `computeUnusedDirectiveFixRange`
 * @see ./unused-directive-fix.test.ts — the end-to-end `--fix` outputs
 * @see https://www.gnu.org/software/bash/manual/html_node/Escape-Character.html
 */
import { parseWithPositionsSync } from 'sh-ast';
import { describe, expect, it } from 'vitest';
import { ShellSourceCode } from '../src/language/shell-source-code.js';
import { adaptSyntaxFile } from '../src/language/syntax-view.js';
import type { ShellNode } from '../src/language/syntax-view.js';

/**
 * Builds a `ShellSourceCode` for `source` from sh-ast's real parse with
 * comments kept, exactly as the language's own parser projects it.
 */
function sourceCodeFor(source: string): ShellSourceCode {
  const parsed = parseWithPositionsSync(source, { KeepComments: true });
  return new ShellSourceCode({
    text: source,
    ast: adaptSyntaxFile(parsed.File, source, parsed.Positions),
  });
}

/** The range ESLint core reads (`getRange`) off each disable directive's backing node, in source order. */
function directiveRanges(source: string): [number, number][] {
  const sourceCode = sourceCodeFor(source);
  return sourceCode
    .getDisableDirectives()
    .directives.map((directive) => [...sourceCode.getRange(directive.node as ShellNode)]);
}

describe('unused-directive fix range around line continuations', () => {
  it('keeps the bare range when the previous line is a CRLF-terminated continuation', () => {
    // `printf x \` is [0, 10), CR is 10, LF is 11, and the comment is [12, 49).
    const source = 'printf x \\\r\n# eslint-disable-next-line probe/noop\r\necho bye\r\n';

    expect(directiveRanges(source)).toEqual([[12, 49]]);
  });

  it('widens over the CRLF terminator when the previous CRLF line is not a continuation', () => {
    // `echo hi` is [0, 7), CRLF is [7, 9), the comment is [9, 46), and its CRLF is [46, 48).
    const source = 'echo hi\r\n# eslint-disable-next-line probe/noop\r\necho bye\r\n';

    expect(directiveRanges(source)).toEqual([[9, 48]]);
  });

  it('keeps the bare range when the continuation backslash is the first byte of the file', () => {
    // `\` is 0, LF is 1, and the comment is [2, 39).
    const source = '\\\n# eslint-disable-next-line probe/noop\necho bye\n';

    expect(directiveRanges(source)).toEqual([[2, 39]]);
  });

  it('widens when the previous line ends in an escaped backslash (an even run)', () => {
    // `echo a ` is [0, 7), `\\` is [7, 9), LF is 9, the comment is [10, 47), and its LF is 47.
    const source = 'echo a \\\\\n# eslint-disable-next-line probe/noop\necho bye\n';

    expect(directiveRanges(source)).toEqual([[10, 48]]);
  });

  it('keeps the bare range when the previous line ends in an odd run of three backslashes', () => {
    // The comment is indented so that, once the continuation joins the lines,
    // a blank still separates `#` from the word before it and it starts a
    // comment. `echo a ` is [0, 7), `\\\` is [7, 10), LF is 10, the indent
    // is [11, 13), and the comment is [13, 50).
    const source = 'echo a \\\\\\\n  # eslint-disable-next-line probe/noop\necho bye\n';

    expect(directiveRanges(source)).toEqual([[13, 50]]);
  });
});
