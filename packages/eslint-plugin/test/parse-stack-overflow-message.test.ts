/**
 * Criterion 2 of https://github.com/mike-north/eslint-sh/issues/220: if the
 * parser still overflows the stack on input the guards did not predict,
 * `ShellLanguage.parse` reports a fatal message that names the cause instead
 * of V8's bare text. The parser is mocked to throw, so no real overflow runs.
 * Also checks that input the guard refuses never reaches the parser.
 *
 * @see ../src/language/shell-language.ts
 */
import * as shAst from 'sh-ast';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { verifyShell } from './helpers.js';

vi.mock('sh-ast', async (importOriginal) => {
  const actual = await importOriginal<typeof import('sh-ast')>();
  return { ...actual, parseWithPositionsSync: vi.fn(actual.parseWithPositionsSync) };
});

const parse = vi.mocked(shAst.parseWithPositionsSync);

afterEach(() => {
  parse.mockClear();
});

describe('a stack overflow inside the parser becomes a message that names the cause', () => {
  it('maps RangeError "Maximum call stack size exceeded" to the nesting message at line 1, column 1', () => {
    parse.mockImplementationOnce(() => {
      throw new RangeError('Maximum call stack size exceeded');
    });
    const messages = verifyShell('echo ok\n', { filename: 'x.sh' });
    expect(
      messages.map(({ fatal, message, line, column }) => ({ fatal, message, line, column })),
    ).toEqual([
      {
        fatal: true,
        message:
          'Parsing error: This file nests too deeply for the shell parser: it ran out of call stack while parsing (Maximum call stack size exceeded). Reduce the nesting, for example by moving inner parts into functions or variables.',
        line: 1,
        column: 1,
      },
    ]);
  });

  it('negative: another RangeError is reported as a parser runtime failure with its own message', () => {
    parse.mockImplementationOnce(() => {
      throw new RangeError('Invalid array length');
    });
    const messages = verifyShell('echo ok\n', { filename: 'x.sh' });
    expect(messages.map(({ message }) => message)).toEqual([
      'Parsing error: eslint-sh parser runtime failure (not a syntax error in this file): Invalid array length',
    ]);
  });

  it('negative: an ordinary file still reaches the real parser and lints without a fatal message', () => {
    expect(verifyShell('echo ok\n', { filename: 'x.sh' })).toEqual([]);
    expect(parse).toHaveBeenCalledTimes(1);
  });

  it('input the guard refuses never reaches the parser', () => {
    const deep = `echo \${#x}${'$('.repeat(400)}x${')'.repeat(400)}\n`;
    const messages = verifyShell(deep, { filename: 'x.sh' });
    expect(messages).toHaveLength(1);
    expect(messages[0]?.message).toContain('nests too deeply for the shell parser');
    expect(parse).not.toHaveBeenCalled();
  });
});
