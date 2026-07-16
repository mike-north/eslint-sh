/**
 * Position info attached to a {@link ShParseError}.
 *
 * @public
 */
export interface ShParseErrorInfo {
  /** 1-based line number, exactly as reported by mvdan/sh. */
  line: number;
  /**
   * 1-based column number, in **UTF-16 code units** — converted from
   * mvdan/sh's own byte-counting column so it agrees with
   * {@link ShNode.loc}'s columns (mvdan/sh reports `column` as a byte count
   * on the source line, not a UTF-16 code unit count; see
   * design/ARCHITECTURE.md's "Byte→UTF-16 conversion"). For ASCII-only
   * source text this is numerically identical to mvdan/sh's own column.
   */
  column: number;
  /** The filename used for the parse (see {@link ParseOptions.filename}). */
  filename: string;
}

/**
 * Thrown by {@link parseSync} when shell source fails to parse. Carries the
 * real position mvdan/sh reported — never 1:1 placeholders: `.line` is
 * 1-based exactly as mvdan/sh reports it, and `.column` is converted to
 * UTF-16 code units so it agrees with {@link ShNode.loc}'s columns (mvdan/sh
 * itself reports `column` as a byte count on the source line — see
 * {@link ShParseErrorInfo.column}). The unconverted, raw byte-column
 * position appears only inside `.message`, mvdan/sh's own formatted string,
 * verbatim.
 *
 * @public
 */
export class ShParseError extends Error {
  readonly line: number;
  readonly column: number;
  readonly filename: string;

  constructor(message: string, info: ShParseErrorInfo) {
    super(message);
    this.name = 'ShParseError';
    this.line = info.line;
    this.column = info.column;
    this.filename = info.filename;
  }
}
