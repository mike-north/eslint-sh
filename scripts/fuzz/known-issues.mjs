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
const KNOWN_ISSUES = [
  {
    id: 'sh-ast-heredoc-non-ascii-delimiter',
    summary:
      'sh-ast cannot close a here-document whose delimiter starts with a non-ASCII character: `cat <<é\\né\\n` fails with "unclosed here-document `é`" (bash and dash accept it).',
    matches: (failure) =>
      failure.signature === 'parse|(language)|original' &&
      /unclosed here-document `[^\x00-\x7f]/u.test(failure.detail),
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
    id: 'sh-ast-comment-backslash-after-compound',
    summary:
      'sh-ast reads a comment that ends in a backslash after a compound command as a line continuation: the two lines `if :; then :; fi #\\` and `x` fail with "statements must be separated by &, ; or a newline" (likewise after `done` or `}`). Bash and dash end the comment at the newline, as sh-ast does after a simple command.',
    matches: (failure) =>
      failure.signature === 'parse|(language)|original' &&
      /statements must be separated by &, ; or a newline; previous line "[^"]*#[^"]*\\\\(?:\\r)?"$/u.test(
        failure.detail,
      ),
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

/** The known issue `failure` is an instance of, or undefined. */
export function knownIssueOf(failure) {
  return KNOWN_ISSUES.find((issue) => issue.matches(failure));
}
