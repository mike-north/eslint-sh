/**
 * Unit coverage for the byte->UTF-16 mapping invariant stated in
 * design/ARCHITECTURE.md: "every byte offset the parser emits falls on a
 * UTF-8 code-point boundary (the map throws otherwise)". Not one of the
 * numbered acceptance criteria in issue #4, but a documented invariant this
 * module must uphold — a bad offset should fail loudly, not silently
 * produce a corrupted position.
 */
import { describe, expect, it } from 'vitest';
import { makeByteToUtf16 } from '../src/normalize.js';

describe('makeByteToUtf16', () => {
  it('maps ASCII byte offsets 1:1 to UTF-16 indices', () => {
    const toUtf16 = makeByteToUtf16('echo hi');
    expect(toUtf16(0)).toBe(0);
    expect(toUtf16(4)).toBe(4);
    expect(toUtf16(7)).toBe(7);
  });

  it('maps multibyte byte offsets to their UTF-16 index, not a 1:1 byte count', () => {
    // "é" is 2 bytes (U+00E9) but 1 UTF-16 code unit.
    const toUtf16 = makeByteToUtf16('é!');
    expect(toUtf16(0)).toBe(0);
    expect(toUtf16(2)).toBe(1); // after the 2-byte é, at UTF-16 index 1
    expect(toUtf16(3)).toBe(2); // after "!'
  });

  it('maps a 4-byte astral code point (emoji) to a 2-UTF-16-unit surrogate pair boundary', () => {
    // "🎉" (U+1F389) is 4 bytes in UTF-8 and 2 UTF-16 code units (surrogate pair).
    const toUtf16 = makeByteToUtf16('🎉x');
    expect(toUtf16(0)).toBe(0);
    expect(toUtf16(4)).toBe(2);
    expect(toUtf16(5)).toBe(3);
  });

  it('throws for a byte offset that does not fall on a UTF-8 code point boundary', () => {
    // "é" occupies byte offsets [0,2); offset 1 is mid-code-point.
    const toUtf16 = makeByteToUtf16('é!');
    expect(() => toUtf16(1)).toThrow(/not a UTF-8 code point boundary/);
  });
});
