/**
 * Coordinates belong to the exact source string ESLint indexes. Upstream positions
 * count bytes; this adapter derives UTF-16 indices and columns without replacing or
 * mutating the raw syntax position. Display widths, graphemes, and tab expansion
 * are deliberately outside this contract.
 */

/** A source boundary expressed in JavaScript indexing and ESLint's one-based location convention. @internal */
export interface ISourceCoordinate {
  readonly index: number;
  readonly line: number;
  readonly column: number;
}

/** Source-bound conversion shared by tree projection and diagnostic adaptation. @internal */
export class SourceCoordinates {
  /** Only complete UTF-8 character boundaries have meaningful JavaScript counterparts. */
  readonly #byteIndices = new Map<number, number>();
  /** UTF-16 start indices of lines; CRLF becomes one line break at its LF. */
  readonly #lineStarts: number[] = [0];
  /** The source extent constrains all derived ranges, including empty-file fallback. */
  readonly #length: number;

  /** Build one reusable coordinate index for the exact source passed to the parser. @internal */
  constructor(source: string) {
    this.#length = source.length;
    let bytes = 0;
    let index = 0;
    this.#byteIndices.set(0, 0);
    const encoder = new TextEncoder();
    for (const character of source) {
      bytes += encoder.encode(character).length;
      index += character.length;
      this.#byteIndices.set(bytes, index);
      if (character === '\n') {
        this.#lineStarts.push(index);
      }
    }
  }

  /** Reject mismatched/out-of-source/interior-byte positions rather than inventing a fix boundary. @internal */
  fromByteOffset(offset: number): ISourceCoordinate {
    const index = this.#byteIndices.get(offset);
    if (!Number.isInteger(offset) || index === undefined) {
      throw new RangeError(`byte offset ${String(offset)} is not a boundary in this source`);
    }
    return this.atIndex(index);
  }

  /** Derive a one-based location from a known JavaScript source index. @internal */
  atIndex(index: number): ISourceCoordinate {
    if (!Number.isInteger(index) || index < 0 || index > this.#length) {
      throw new RangeError(`UTF-16 index ${String(index)} is outside this source`);
    }
    let low = 0;
    let high = this.#lineStarts.length;
    while (low + 1 < high) {
      const middle = Math.floor((low + high) / 2);
      if (this.#lineStarts[middle] <= index) {
        low = middle;
      } else {
        high = middle;
      }
    }
    return { index, line: low + 1, column: index - this.#lineStarts[low] + 1 };
  }
}
