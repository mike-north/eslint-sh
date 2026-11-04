/**
 * U+0080 in a linted file. mvdan/sh's reader uses that code point as its internal
 * end-of-input marker, so outside quotes the parser stops there without an error. Linting
 * must not silently skip the rest of the file: a policy rule such as `sh/no-eval` would
 * otherwise never see an `eval` after the character. The file instead fails with one fatal
 * parse message at the first U+0080, in ESLint's UTF-16 columns.
 *
 * @see https://pkg.go.dev/unicode/utf8#RuneSelf — the value mvdan/sh's reader treats as end of input
 */
import { describe, expect, it } from 'vitest';
import { verifyShell } from './helpers.js';

/** The fatal message for a file that holds U+0080, with the prefix ESLint adds to parse errors. */
const MESSAGE =
  'Parsing error: the character U+0080 is not supported: the parser reads it as end of input';

describe('a file holding U+0080', () => {
  it('fails with a fatal message instead of linting only the text before it', () => {
    const messages = verifyShell('echo a\u0080b\neval "$x"\n', {
      rules: { 'sh/no-eval': 'error' },
    });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ fatal: true, line: 1, column: 7, message: MESSAGE });
  });

  it('places the message at the first U+0080 in UTF-16 columns after multibyte text', () => {
    // Line 2 is `# é \u0080`: `#`, space, `é` (one UTF-16 unit), space, so column 5.
    const messages = verifyShell('echo hi\n# é \u0080\n');
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ fatal: true, line: 2, column: 5, message: MESSAGE });
  });

  it('still lints a file holding U+0081, the next code point, as ordinary text', () => {
    const messages = verifyShell('echo a\u0081b\neval "$x"\n', {
      rules: { 'sh/no-eval': 'error' },
    });
    expect(messages.map((m) => [m.ruleId, m.line])).toEqual([['sh/no-eval', 2]]);
  });
});
