/**
 * A real stack overflow inside the WASM parser, with the guard switched off so
 * that the input reaches it: `ShellLanguage.parse` must recognize one from V8's
 * own trace, and later files must not reach the damaged parser. Mocked traces
 * in `parse-stack-overflow-message.test.ts` cannot show that the recognition
 * matches what V8 really reports.
 *
 * This file has a single test on purpose. The overflow leaves this worker's
 * parser unusable, and `sh-ast` keeps one instance per thread.
 *
 * @see ../src/language/shell-language.ts
 */
import { describe, expect, it, vi } from 'vitest';
import { verifyShell } from './helpers.js';

vi.mock('../src/language/parse-depth-guard.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/language/parse-depth-guard.js')>()),
  findParseDepthViolation: () => undefined,
}));

describe('a real overflow in the parser', () => {
  it('retires the parser: this file names the cause, and the next names this file', () => {
    // `${#x}` hides the rest of the line from sh-ast's own guard, and 6,000
    // levels is about six times what the parser's stack takes.
    const deep = `echo \${#x}${'$('.repeat(6_000)}x${')'.repeat(6_000)}\n`;
    const [first, ...others] = verifyShell(deep, { filename: 'deep.sh' });
    expect(others).toEqual([]);
    expect(first.fatal).toBe(true);
    expect(first.message).toBe(
      'Parsing error: eslint-sh parser runtime failure (not a syntax error in this file): this file nests too deeply for the shell parser, which ran out of call stack (Maximum call stack size exceeded) and cannot be reused, so eslint-sh parses no more files in this process. Reduce the nesting, for example by moving inner parts into functions or variables.',
    );

    expect(verifyShell('echo ok\n', { filename: 'next.sh' }).map(({ message }) => message)).toEqual(
      [
        'Parsing error: eslint-sh parser runtime failure (not a syntax error in this file): this file was not parsed, because the shell parser ran out of call stack on deep.sh earlier in this process and cannot be reused. Reduce the nesting in that file or exclude it, then run eslint again.',
      ],
    );
  }, 60_000);
});
