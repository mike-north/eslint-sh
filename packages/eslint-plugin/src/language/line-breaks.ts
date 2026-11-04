/**
 * Line-break handling shared by rules, so a CRLF file lints like its LF
 * equivalent: an edit that writes a line break uses the file's own style, and
 * report text quoting source never prints the `\r` of a `\r\n`.
 */

/**
 * The line break an edit to `text` writes: the file's first line break, so a
 * CRLF file stays CRLF, or `\n` when `text` has none.
 * @internal
 */
export function lineBreakOf(text: string): string {
  return /\r\n|\n|\r/u.exec(text)?.[0] ?? '\n';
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
