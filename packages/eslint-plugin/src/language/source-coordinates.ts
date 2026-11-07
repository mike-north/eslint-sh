/**
 * Coordinates belong to the exact source string ESLint indexes. Upstream positions
 * count bytes; this adapter derives UTF-16 indices and columns without replacing or
 * mutating the raw syntax position. Display widths, graphemes, and tab expansion
 * are deliberately outside this contract.
 *
 * ESLINT_SH_SOURCE_RANGE rejects an inexact or out-of-source boundary instead of inventing a location or edit range.
 */

/** A source boundary expressed in JavaScript indexing and ESLint's one-based location convention. @internal */
export interface ISourceCoordinate {
  readonly index: number;
  readonly line: number;
  readonly column: number;
}

/**
 * Sentinel in the byte table for an offset that falls inside a multi-byte
 * UTF-8 sequence: such an offset has no JavaScript string counterpart.
 */
const INTERIOR_BYTE = -1;

/** Source-bound conversion shared by tree projection and diagnostic adaptation. @internal */
export class SourceCoordinates {
  /**
   * UTF-16 index for every UTF-8 byte offset from 0 through the encoded
   * length; {@link INTERIOR_BYTE} marks offsets that are not character
   * boundaries. Byte offsets are the encoding `TextEncoder` produces for the
   * source, so a lone surrogate occupies the three bytes of U+FFFD.
   */
  readonly #byteIndices: Int32Array;
  /** UTF-16 start indices of lines; CRLF becomes one line break at its LF. */
  readonly #lineStarts: number[] = [0];
  /** The source extent constrains all derived ranges, including empty-file fallback. */
  readonly #length: number;

  /**
   * Build one reusable coordinate index for the exact source passed to the parser.
   * UTF-8 widths are computed from UTF-16 code units rather than by encoding.
   * @internal
   */
  constructor(source: string) {
    this.#length = source.length;
    // No UTF-16 code unit needs more than three UTF-8 bytes (a surrogate pair
    // is two units and four bytes), so this bounds the encoded length.
    const byteIndices = new Int32Array(source.length * 3 + 1).fill(INTERIOR_BYTE);
    byteIndices[0] = 0;
    let bytes = 0;
    let index = 0;
    while (index < source.length) {
      const unit = source.charCodeAt(index);
      let width = 3;
      let units = 1;
      if (unit < 0x80) {
        width = 1;
      } else if (unit < 0x800) {
        width = 2;
      } else if (unit >= 0xd800 && unit <= 0xdbff && index + 1 < source.length) {
        const next = source.charCodeAt(index + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          // A surrogate pair is one supplementary character: four bytes.
          width = 4;
          units = 2;
        }
      }
      // Every other unit, including a lone surrogate (encoded as U+FFFD), is three bytes.
      bytes += width;
      index += units;
      byteIndices[bytes] = index;
      if (unit === 0x0a) {
        this.#lineStarts.push(index);
      }
    }
    this.#byteIndices = byteIndices.subarray(0, bytes + 1);
  }

  /** Reject mismatched/out-of-source/interior-byte positions rather than inventing a fix boundary. @internal */
  fromByteOffset(offset: number): ISourceCoordinate {
    const index =
      Number.isInteger(offset) && offset >= 0 && offset < this.#byteIndices.length
        ? this.#byteIndices[offset]
        : INTERIOR_BYTE;
    if (index === INTERIOR_BYTE) {
      throw Object.assign(
        new RangeError(`byte offset ${String(offset)} is not a boundary in this source`),
        { code: 'ESLINT_SH_SOURCE_RANGE' },
      );
    }
    return this.atIndex(index);
  }

  /** Derive a one-based location from a known JavaScript source index. @internal */
  atIndex(index: number): ISourceCoordinate {
    if (!Number.isInteger(index) || index < 0 || index > this.#length) {
      throw Object.assign(new RangeError(`UTF-16 index ${String(index)} is outside this source`), {
        code: 'ESLINT_SH_SOURCE_RANGE',
      });
    }
    let low = 0;
    let high = this.#lineStarts.length;
    while (low + 1 < high) {
      const middle = (low + high) >>> 1;
      if (this.#lineStarts[middle] <= index) {
        low = middle;
      } else {
        high = middle;
      }
    }
    return { index, line: low + 1, column: index - this.#lineStarts[low] + 1 };
  }

  /**
   * Derive the JavaScript source index of a one-based `line`/`column`. The
   * column may name any position on the line up to and including its line
   * break (or the end of the source on the last line), the same range a
   * location from {@link SourceCoordinates.atIndex} can take.
   * @internal
   */
  indexAt(line: number, column: number): number {
    if (!Number.isInteger(line) || line < 1 || line > this.#lineStarts.length) {
      throw Object.assign(
        new RangeError(
          `line ${String(line)} is outside this source (lines 1-${String(this.#lineStarts.length)})`,
        ),
        { code: 'ESLINT_SH_SOURCE_RANGE' },
      );
    }
    const start = this.#lineStarts[line - 1];
    const last = line === this.#lineStarts.length ? this.#length : this.#lineStarts[line] - 1;
    if (!Number.isInteger(column) || column < 1 || start + column - 1 > last) {
      throw Object.assign(
        new RangeError(
          `column ${String(column)} is outside line ${String(line)} (columns 1-${String(last - start + 1)})`,
        ),
        { code: 'ESLINT_SH_SOURCE_RANGE' },
      );
    }
    return start + column - 1;
  }
}
