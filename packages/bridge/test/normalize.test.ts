/**
 * Unit coverage for the byte->UTF-16 mapping invariant stated in
 * design/ARCHITECTURE.md: "every byte offset the parser emits falls on a
 * UTF-8 code-point boundary (the map throws otherwise)". Not one of the
 * numbered acceptance criteria in issue #4, but a documented invariant this
 * module must uphold — a bad offset should fail loudly, not silently
 * produce a corrupted position.
 */
import { describe, expect, it } from 'vitest';
import { makeByteToUtf16, normalize } from '../src/normalize.js';
import type { JsonValue } from '../src/normalize.js';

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

describe('normalize — guard branches', () => {
  // A minimal well-formed Pos/End pair, reused across fixtures below.
  const pos = { Offset: 0, Line: 1, Col: 1 };

  it('throws when the root value is not a node (missing Pos/End)', () => {
    expect(() => normalize({}, '')).toThrow(/root value is not a node \(missing Pos\/End\)/);
  });

  it('throws when a nested field has no resolvable type (no "Type" and no static schema fallback)', () => {
    // `Assign.Index` is a documented `null`-schema field in
    // STATIC_CHILD_TYPES — it holds a child only when the source uses
    // array-index assignment (`a[0]=x`), and typedjson always tags it with
    // its own "Type" in that case. A rawNode-shaped `Index` value with no
    // "Type" of its own has no way to resolve a type: not from itself (no
    // "Type" field) and not from the schema (explicitly `null`).
    const root: JsonValue = {
      Pos: pos,
      End: pos,
      Stmts: [{ Type: 'Assign', Pos: pos, End: pos, Index: { Pos: pos, End: pos } }],
    };
    expect(() => normalize(root, 'x=1')).toThrow(/node without resolvable type/);
  });
});
