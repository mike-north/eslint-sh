/**
 * Unicode control characters are source text, never lexer sentinels. Every
 * fixture must reach later commands without a false parser error. The shell
 * contexts exercise literal contents, comments, delimiters and UTF-16 locations.
 */
import { describe, expect, it } from 'vitest';
import { verifyShell } from './helpers.js';

/** A non-ASCII control character which must remain source data. */
const U = '\u0080';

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
  // A quoted delimiter makes the heredoc body literal; control characters
  // there must not suppress later policy checks.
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

describe.each(['\u0080', '\u0081'])(
  'Unicode source character %j never hides later commands',
  (character) => {
    it.each([
      [`echo a${character}b\neval "$x"\n`, 2],
      [`echo a${character}b\r\neval "$x"\r\n`, 2],
      [`# c${character}\neval "$x"\n`, 2],
      [`${character}echo x\neval "$x"\n`, 2],
      [`cat <<E${character}F\nabc\nE${character}F\neval "$x"\n`, 4],
      [`eval "$x"\necho ok ${character}`, 1],
      [`eval "$x"\n${character}`, 1],
      [`cat <<'EOF'\nabc${character}def\nEOF\necho a${character}b\neval "$x"\n`, 5],
      [`echo hi\n# é ${character}\neval "$x"\n`, 3],
      [`echo é€😀x${character}y\neval "$x"\n`, 2],
      [`echo '${character}'\neval "$x"\n`, 2],
      [`echo "${character}"\neval "$x"\n`, 2],
      [`echo $'${character}'\neval "$x"\n`, 2],
      [`echo $(echo ${character})\neval "$x"\n`, 2],
      [`case $x in\n a${character}b) echo 1;;\nesac\neval "$x"\n`, 4],
      [`cat <<EOF\nabc${character}def\nEOF\neval "$x"\n`, 4],
    ] as const)('reaches eval in %j at line %i', (code, line) => {
      expect(lint(code)).toEqual(evalAt(line));
    });

    it('accepts a file containing only the character', () => {
      expect(lint(character)).toEqual([]);
    });
  },
);

describe('syntax errors remain positioned', () => {
  it('keeps ordinary syntax errors and their UTF-16 location after multibyte source', () => {
    expect(verifyShell('echo é😀\necho "\u0080\n')[0]).toMatchObject({
      fatal: true,
      line: 2,
      column: 6,
      message: 'Parsing error: reached EOF without closing quote `"`',
    });
  });
});

describe('code points next to U+0080 are ordinary text', () => {
  // Nearby control characters and Latin-1-like text are ordinary Unicode too.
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
