/**
 * Line-break handling shared by rules, so a CRLF file lints like its LF
 * equivalent: an edit that writes a line break uses the edited line's style, and
 * report text quoting source never prints the `\r` of a `\r\n`.
 */

/**
 * The terminator of the line containing `offset`, or LF for an unterminated
 * line. Only LF ends a shell source line, with an optional preceding CR.
 * @internal
 */
export function lineBreakOf(text: string, offset: number): '\n' | '\r\n' {
  const end = text.indexOf('\n', offset);
  return end > 0 && text[end - 1] === '\r' ? '\r\n' : '\n';
}

/**
 * A line break after generated shell code. A comment keeps CR out of the
 * preceding token when the edited line ends with CRLF.
 * @internal
 */
export function shellLineBreakOf(text: string, offset: number): string {
  return lineBreakOf(text, offset) === '\r\n' ? ' #\r\n' : '\n';
}

/**
 * `excerpt` (source text a message quotes) with each `\r\n` written as `\n`,
 * so a quoted multi-line construct reads the same in a CRLF file as in its LF
 * equivalent.
 * @internal
 */
export function messageExcerpt(excerpt: string): string {
  return excerpt.replace(/\r\n/gu, '\n');
}
