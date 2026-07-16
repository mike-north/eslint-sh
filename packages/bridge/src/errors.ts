/**
 * Position info attached to a {@link ShParseError}.
 *
 * @public
 */
export interface ShParseErrorInfo {
  /** 1-based line number, exactly as reported by mvdan/sh. */
  line: number;
  /**
   * 1-based column number, exactly as reported by mvdan/sh — a **byte**
   * count, not a UTF-16 code unit count (unlike {@link ShNode.loc}). This
   * mirrors mvdan/sh's own error-reporting convention; see
   * design/ARCHITECTURE.md.
   */
  column: number;
  /** The filename used for the parse (see {@link ParseOptions.filename}). */
  filename: string;
}

/**
 * Thrown by {@link parseSync} when shell source fails to parse. Carries the
 * exact position mvdan/sh reported — never 1:1 placeholders.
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
