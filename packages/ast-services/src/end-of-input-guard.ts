import { ParseError } from 'sh-ast';

/**
 * U+0080, which mvdan/sh's reader uses as its internal end-of-input marker (`utf8.RuneSelf`).
 * Outside quotes the parser stops at it without an error, so everything after it would be
 * missing from the tree: `format` would drop that code and an editor's tree would omit it.
 */
const END_OF_INPUT_MARKER = '\u0080';

/**
 * The syntax error to raise for `text` when it holds U+0080, positioned at the first one, or
 * `undefined` when it holds none. Callers check before parsing so that a silently truncated
 * tree can never reach them; inside quotes the parser would fail anyway, with a misleading
 * "reached EOF" message, so the check is applied wherever the character appears.
 *
 * @param text - The source about to be parsed.
 * @param filename - The `Filename` parse option, carried on the error as the parser would.
 * @internal
 */
export function endOfInputMarkerError(
  text: string,
  filename: ParseError['Filename'] = '',
): ParseError | undefined {
  const index = text.indexOf(END_OF_INPUT_MARKER);
  if (index === -1) return undefined;
  const before = text.slice(0, index);
  const lineStart = before.lastIndexOf('\n') + 1;
  const encoder = new TextEncoder();
  const offset = encoder.encode(before).length;
  const line = before.split('\n').length;
  const col = encoder.encode(before.slice(lineStart)).length + 1;
  const reason = 'the character U+0080 is not supported: the parser reads it as end of input';
  const prefix = typeof filename === 'string' && filename !== '' ? `${filename}:` : '';
  return new ParseError(
    `${prefix}${String(line)}:${String(col)}: ${reason}`,
    filename,
    {
      Offset: offset,
      Line: line,
      Col: col,
      IsValid: true,
      IsRecovered: false,
      OffsetOverflow: false,
    },
    reason,
    false,
    null,
  );
}
