/**
 * U+0080 in a linted file. mvdan/sh's reader uses that code point as its internal
 * end-of-input marker. Whether that loses text depends on where the character sits, and each
 * position below was run against the real parser (sh-ast 0.7.0) rather than assumed:
 *
 * - Read as an ordinary character, tree complete: the body of a heredoc with a quoted
 *   delimiter (`'EOF'`, `"EOF"`, `\EOF`, `<<-'EOF'`, also with CRLF line endings), after a
 *   backslash, and at the end of a word or comment that ends the file. These files lint.
 * - Parser stops, tree silently truncated, no error: a comment, an unquoted word, the start of
 *   the file, a word or line of its own at the end of the file, an unquoted heredoc delimiter.
 *   Linting must not skip the rest of the file (a policy rule such as `sh/no-eval` would never
 *   see an `eval` after the character), so these fail with one fatal message at the first
 *   U+0080 that loses text, in ESLint's UTF-16 columns.
 * - Parser reports its own error: inside single or double quotes, `$'...'`, `$(...)`, and a
 *   case pattern, and in an unquoted heredoc body. Those stay the parser's fatal message.
 *
 * @see https://pkg.go.dev/unicode/utf8#RuneSelf — the value mvdan/sh's reader treats as end of input
 * @see https://www.gnu.org/software/bash/manual/html_node/Redirections.html#Here-Documents — a quoted delimiter makes the body literal text
 */
import { describe, expect, it } from 'vitest';
import { verifyShell } from './helpers.js';

const U = '\u0080';

/** The fatal message for a file that loses text at U+0080, with the prefix ESLint adds to parse errors. */
const MESSAGE =
  'Parsing error: the character U+0080 is not supported: the parser reads it as end of input';

/** Lints `code` with `sh/no-eval` and reduces each message to what the tests assert on. */
function lint(
  code: string,
): { ruleId: string | null; fatal: boolean; line: number; column: number }[] {
  return verifyShell(code, { rules: { 'sh/no-eval': 'error' } }).map((m) => ({
    ruleId: m.ruleId,
    fatal: m.fatal === true,
    line: m.line,
    column: m.column,
  }));
}

/** The one `sh/no-eval` finding a complete tree must produce, at column 1 of `line`. */
function evalAt(line: number) {
  return [{ ruleId: 'sh/no-eval', fatal: false, line, column: 1 }];
}

describe('U+0080 the parser reads as an ordinary character: the file still lints', () => {
  // Regression: these linted correctly before the guard and a guard that refused every U+0080
  // turned them into fatal parse errors although the tree was complete.
  it('lints past U+0080 in the body of a heredoc with a quoted delimiter', () => {
    expect(lint(`cat <<'EOF'\nabc${U}def\nEOF\neval "$x"\n`)).toEqual(evalAt(4));
  });

  it('lints past U+0080 in a quoted-delimiter heredoc body with CRLF line endings', () => {
    expect(lint(`cat <<'EOF'\r\nabc${U}def\r\nEOF\r\neval "$x"\r\n`)).toEqual(evalAt(4));
  });

  it.each([
    ['a double-quoted delimiter', `cat <<"EOF"\nabc${U}def\nEOF\neval "$x"\n`],
    ['a backslash-quoted delimiter', `cat <<\\EOF\nabc${U}def\nEOF\neval "$x"\n`],
    ['<<- with a tab-indented body', `cat <<-'EOF'\n\tabc${U}def\n\tEOF\neval "$x"\n`],
  ])('lints past U+0080 in a heredoc body with %s', (_name, code) => {
    expect(lint(code)).toEqual(evalAt(4));
  });

  it('lints past U+0080 after a backslash', () => {
    // Regression: `echo \<U+0080>x` keeps the character as an escaped literal.
    expect(lint(`echo \\${U}x\neval "$x"\n`)).toEqual(evalAt(2));
  });

  it('lints past an escaped U+0080 inside double quotes', () => {
    expect(lint(`echo "\\${U}"\neval "$x"\n`)).toEqual(evalAt(2));
  });

  it('lints a quoted-delimiter heredoc with U+0080 followed by a comment and an eval', () => {
    // The comment after the heredoc is in the tree, and so is the `eval` after the comment.
    expect(lint(`cat <<'EOF'\nabc${U}def\nEOF\n# trailing\neval "$x"\n`)).toEqual(evalAt(5));
  });

  it('lints a quoted-delimiter heredoc with U+0080 that is followed only by a comment', () => {
    expect(lint(`cat <<'EOF'\nabc${U}def\nEOF\n# trailing\n`)).toEqual([]);
  });

  it('lints a file whose last character is U+0080 inside the final word or comment', () => {
    // The parser keeps the character in the tree here, so nothing is lost.
    expect(lint(`eval "$x"\necho ok${U}`)).toEqual(evalAt(1));
    expect(lint(`eval "$x"\n# c${U}`)).toEqual(evalAt(1));
  });
});

describe('U+0080 where the parser drops text: the file fails at that character', () => {
  const fatalAt = (line: number, column: number) => [{ ruleId: null, fatal: true, line, column }];

  it('fails on U+0080 in an unquoted word instead of linting only the text before it', () => {
    const messages = verifyShell('echo a\u0080b\neval "$x"\n', {
      rules: { 'sh/no-eval': 'error' },
    });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ fatal: true, line: 1, column: 7, message: MESSAGE });
  });

  it('fails on U+0080 in an unquoted word with CRLF line endings', () => {
    expect(lint(`echo a${U}b\r\neval "$x"\r\n`)).toEqual(fatalAt(1, 7));
  });

  it('fails on U+0080 in a comment, which would otherwise end the file there', () => {
    expect(lint(`# c${U}\neval "$x"\n`)).toEqual(fatalAt(1, 4));
  });

  it('fails on U+0080 as the first character', () => {
    expect(lint(`${U}eval "$x"\n`)).toEqual(fatalAt(1, 1));
  });

  it('fails on a file holding only U+0080', () => {
    expect(lint(U)).toEqual(fatalAt(1, 1));
  });

  it('fails on U+0080 in an unquoted heredoc delimiter', () => {
    // The delimiter `E<U+0080>F` is cut to `E`, and everything after the first line is lost.
    expect(lint(`cat <<E${U}F\nabc\nE${U}F\neval "$x"\n`)).toEqual(fatalAt(1, 8));
  });

  it('fails on a U+0080 that is the last character as a word or line of its own', () => {
    // The parser drops the character itself here, so a formatter would change the file.
    expect(lint(`eval "$x"\necho ok ${U}`)).toEqual(fatalAt(2, 9));
    expect(lint(`eval "$x"\n${U}`)).toEqual(fatalAt(2, 1));
  });

  it('reports the first U+0080 that loses text, not an earlier harmless one', () => {
    // Line 2's U+0080 is read as ordinary text in the heredoc body; line 4's truncates.
    expect(lint(`cat <<'EOF'\nabc${U}def\nEOF\necho a${U}b\neval "$x"\n`)).toEqual(fatalAt(4, 7));
  });

  it('places the message at the first U+0080 in UTF-16 columns after multibyte text', () => {
    // Line 2 is `# é \u0080`: `#`, space, `é` (one UTF-16 unit), space, so column 5.
    const messages = verifyShell('echo hi\n# é \u0080\neval "$x"\n');
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ fatal: true, line: 2, column: 5, message: MESSAGE });
  });

  it('counts an astral character as two UTF-16 columns', () => {
    // `echo é€😀x` is 5 + 1 + 1 + 2 + 1 = 10 UTF-16 units, so U+0080 is at column 11.
    expect(lint(`echo é€😀x${U}y\neval "$x"\n`)).toEqual(fatalAt(1, 11));
  });
});

describe('U+0080 where the parser reports its own error: that error is kept', () => {
  // Observed with sh-ast 0.7.0: the parser fails, so no text is silently dropped and the
  // parser's message (positioned at the opening construct) is what the file gets.
  it.each([
    ['single quotes', `echo '${U}'\neval "$x"\n`, 1, 6, "reached EOF without closing quote `'`"],
    ['double quotes', `echo "${U}"\neval "$x"\n`, 1, 6, 'reached EOF without closing quote `"`'],
    ["$'...'", `echo $'${U}'\neval "$x"\n`, 1, 6, "reached EOF without closing quote `'`"],
    [
      '$(...)',
      `echo $(echo ${U})\neval "$x"\n`,
      1,
      6,
      'reached EOF without matching `$(` with `)`',
    ],
    [
      'a case pattern',
      `case $x in\n a${U}b) echo 1;;\nesac\neval "$x"\n`,
      2,
      2,
      'case patterns must be separated with `|`',
    ],
    [
      'an unquoted heredoc body',
      `cat <<EOF\nabc${U}def\nEOF\neval "$x"\n`,
      1,
      5,
      'unclosed here-document `EOF`',
    ],
  ])('keeps the parser error for U+0080 in %s', (_name, code, line, column, detail) => {
    const messages = verifyShell(code, { rules: { 'sh/no-eval': 'error' } });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      fatal: true,
      line,
      column,
      message: `Parsing error: ${detail}`,
    });
  });
});

describe('code points next to U+0080 are ordinary text', () => {
  // U+007F and U+0081..U+009F are not the end-of-input marker; U+00C2 is the first UTF-8 byte
  // of U+0080 but a lone one is an ordinary character; Latin-1-like text is plain Unicode.
  it.each([
    ['U+0081', '\u0081'],
    ['U+007F', '\u007f'],
    ['U+009F', '\u009f'],
    ['a lone U+00C2', '\u00c2'],
    ['Latin-1-like text', 'caf\u00e9 \u00ff'],
  ])('still lints a file holding %s', (_name, text) => {
    expect(lint(`echo a${text}b\neval "$x"\n`)).toEqual(evalAt(2));
  });
});
