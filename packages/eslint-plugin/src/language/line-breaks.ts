/**
 * Line-break handling shared by rules, so a CRLF file lints like its LF
 * equivalent: an edit that writes a line break uses the file's own style, and
 * report text quoting source never prints the `\r` of a `\r\n`.
 */

/**
 * The line break a body edit writes. A kernel-facing LF shebang can precede
 * a CRLF body, so use the next break in that case. The default is LF.
 * @internal
 */
export function lineBreakOf(text: string): string {
  const breaks = /\r\n|\n|\r/gu;
  const first = breaks.exec(text)?.[0];
  const body = first === '\n' && text.startsWith('#!') ? breaks.exec(text)?.[0] : first;
  return body ?? '\n';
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
