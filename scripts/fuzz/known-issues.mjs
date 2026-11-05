/**
 * Failures the fuzzer finds that belong to a dependency rather than to
 * eslint-sh, each with the minimal reproduction it is filed under. The
 * runner reports a failure matching one of these as known instead of
 * failing, so a short CI run stays deterministic while the dependency is
 * fixed, and a larger run still counts them.
 *
 * Each entry matches on the failure's `signature` (property, rule and kind)
 * and on its `detail`, as narrowly as the evidence allows, so that a new bug
 * with the same signature still fails. Remove an entry when the dependency
 * ships its fix; the run will then show whether eslint-sh needs changes too.
 */
/** A here-document operator whose delimiter, quoted or not, starts with a non-ASCII character. */
const NON_ASCII_HEREDOC_DELIMITER = /<<-?[ \t]*['"\\]?[^\x00-\x7f]/u;

/**
 * Whether some physical line of `text` (split at `\n` only, so U+2028 and
 * U+2029 do not end a line) opens a here-document with a real `<<` or `<<-`
 * operator (not `<<<`) and ends inside a `(` opened after that operator. The
 * line is scanned the way the shell tokenizes it: parentheses inside single or
 * double quotes, after a backslash, or in a comment do not count, and neither
 * does a `<<` inside them. Here-document bodies are skipped, line by line up to
 * each delimiter, since their text is not shell syntax.
 */
function opensHeredocBeforeOpenParen(text) {
  const lines = text.split('\n').map((raw) => (raw.endsWith('\r') ? raw.slice(0, -1) : raw));
  /** Bodies still to skip, in order: each delimiter and whether `<<-` strips its tabs. */
  const pending = [];
  for (const line of lines) {
    if (pending.length > 0) {
      const { delimiter, strip } = pending[0];
      if ((strip ? line.replace(/^\t+/u, '') : line) === delimiter) pending.shift();
      continue;
    }
    let quote = null;
    let heredoc = false;
    let depth = 0;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quote === "'") {
        if (ch === "'") quote = null;
        continue;
      }
      if (ch === '\\') {
        i++;
        continue;
      }
      if (quote === '"') {
        if (ch === '"') quote = null;
        continue;
      }
      if (ch === "'" || ch === '"') quote = ch;
      else if (ch === '#' && (i === 0 || /[ \t;&|()]/u.test(line[i - 1]))) break;
      else if (ch === '<' && line[i + 1] === '<') {
        if (line[i + 2] === '<') {
          i += 2;
          continue;
        }
        const strip = line[i + 2] === '-';
        // The delimiter word: quote removal is all a here-document delimiter undergoes.
        const word = /^[ \t]*((?:'[^']*'|"[^"]*"|\\.|[^\s;&|()<>])+)/u.exec(
          line.slice(i + (strip ? 3 : 2)),
        );
        if (word)
          pending.push({
            delimiter: word[1].replace(/'([^']*)'|"([^"]*)"|\\(.)/gu, '$1$2$3'),
            strip,
          });
        heredoc = true;
        depth = 0;
        i += strip ? 2 : 1;
      } else if (heredoc && ch === '(') depth++;
      else if (heredoc && ch === ')' && depth > 0) depth--;
    }
    if (heredoc && depth > 0) return true;
  }
  return false;
}

/** A comment (a `#` at a word start) whose line ends in a backslash. */
const COMMENT_ENDING_IN_BACKSLASH = /(?:^|[ \t;])#[^\n]*\\\r?$/mu;

const KNOWN_ISSUES = [
  {
    id: 'sh-ast-heredoc-non-ascii-delimiter',
    summary:
      'sh-ast cannot close a here-document whose delimiter starts with a non-ASCII character: `cat <<é\\né\\n` fails with "unclosed here-document `é`" (bash and dash accept it).',
    // The open document swallows the rest of the file, so the error can be
    // any that follows (an unclosed quote, a missing `fi`): match on the text.
    matches: (failure, program) =>
      failure.signature === 'parse|(language)|original' &&
      (/unclosed here-document `[^\x00-\x7f]/u.test(failure.detail) ||
        (program !== undefined && NON_ASCII_HEREDOC_DELIMITER.test(program.text))),
  },
  {
    id: 'sh-ast-function-keyword-subshell-body',
    summary:
      'sh-ast rejects a `function`-keyword definition whose body is a subshell: `function f ( echo a; )` fails with "`function foo(` must be followed by `)`" (Bash runs it).',
    matches: (failure) =>
      failure.signature === 'parse|(language)|original' &&
      /`function foo\(` must be followed by `\)`/u.test(failure.detail),
  },
  {
    id: 'sh-ast-array-element-starting-with-equals',
    summary:
      'sh-ast rejects an unquoted array element that starts with `=`: `x=(a = b)` and `x=(=)` fail with "array element values must be words" (Bash stores `=` as an element).',
    matches: (failure) =>
      failure.signature === 'parse|(language)|original' &&
      /array element values must be words/u.test(failure.detail),
  },
  {
    id: 'sh-ast-comment-backslash-continues-line',
    summary:
      'sh-ast reads a backslash at the end of a comment as a line continuation, joining the next line onto the commented one: `true #\\` then `false` on the next line parses as the one command `true false` (bash and dash run `false` on its own). It shows as a parse error when the joined text is invalid: `{`, `p #\\`, `}` on three lines fails with "reached EOF without matching `{` with `}`", and after `fi` or `done` with "statements must be separated by &, ; or a newline".',
    // Any parse failure of a program holding such a comment: what the join
    // breaks varies, so the message alone cannot identify it.
    matches: (failure, program) =>
      failure.signature === 'parse|(language)|original' &&
      program !== undefined &&
      COMMENT_ENDING_IN_BACKSLASH.test(program.text),
  },
  {
    id: 'sh-ast-heredoc-body-inside-open-paren',
    summary:
      'sh-ast does not read a here-document body that starts inside a `(` left open on the operator\'s line: `cat <<X; (`, then `body`, `X`, `echo in`, `)` on the next lines fails with "unclosed here-document `X`" (the same with `$(` or `( :`), while bash and dash print `body` then `in`. After `{` or `then` it parses.',
    // The swallowed lines can surface as any later parse error.
    matches: (failure, program) =>
      failure.signature === 'parse|(language)|original' &&
      program !== undefined &&
      opensHeredocBeforeOpenParen(program.text),
  },
  {
    id: 'sh-ast-heredoc-crlf-literal-position',
    summary:
      "In a CRLF here-document body, sh-ast starts a literal that follows a line's `\\r` one byte late, at the `\\n`, splitting the line break: in `cat <<A\\r\\n\\r\\nx\\r\\nA\\r\\n` the body starts at byte 10, not 9 (the LF form starts right after `<<A\\n`), and in `cat <<A\\r\\n$x\\r\\nA\\r\\n` the literal after `$x` starts at the `\\n`.",
    matches: (failure) =>
      failure.property === 'boundary' &&
      failure.ruleId === '(language)' &&
      /^node-range:(Lit|Word)$/u.test(failure.kind) &&
      /splits a CRLF line break/u.test(failure.detail),
  },
];

/**
 * The known issue `failure` is an instance of, or undefined. `program` is the
 * generated program the failure came from, which some matchers need.
 */
export function knownIssueOf(failure, program) {
  return KNOWN_ISSUES.find((issue) => issue.matches(failure, program));
}
