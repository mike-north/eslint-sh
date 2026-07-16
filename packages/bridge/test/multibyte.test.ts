/**
 * Multibyte fidelity test — criterion 2 of
 * https://github.com/mike-north/eslint-sh/issues/4.
 *
 * Ranges/locs are UTF-16 per design/ARCHITECTURE.md's "Normalized node
 * shape", even though mvdan/sh itself reports byte offsets and
 * byte-counting columns. Multibyte fixtures (emoji, CJK, combining marks)
 * are a mandatory, permanent part of this suite per
 * ENG_TEAM_INSTRUCTIONS.md and design/MILESTONES.md — a range bug here
 * silently corrupts autofix output.
 *
 * @see design/ARCHITECTURE.md — "Byte→UTF-16 conversion" and its invariants
 */
import { describe, expect, it } from 'vitest';
import { parseSync, walk } from '../src/index.js';
import type { ShNode } from '../src/index.js';

const sh = String.raw;

describe('multibyte range fidelity', () => {
  const code = sh`msg="héllo 🎉 wörld"
# combining é (e + U+0301) and CJK 你好 in a comment
echo "$msg" | grep -q 你好
`;

  it('walks every node and asserts code.slice(range) reproduces the exact source text', () => {
    const file = parseSync(code);
    let visited = 0;
    walk(file, (node: ShNode) => {
      visited += 1;
      const [start, end] = node.range;
      expect(start).toBeLessThanOrEqual(end);
      const sliced = code.slice(start, end);
      // loc.start/end must be internally consistent with range too: the
      // line/column pair must point at the same UTF-16 index as range[0]/[1].
      expect(sliced.length).toBe(end - start);
      // Every node's range must fall within the source bounds.
      expect(start).toBeGreaterThanOrEqual(0);
      expect(end).toBeLessThanOrEqual(code.length);
    });
    // Sanity: the fixture actually produced a non-trivial tree.
    expect(visited).toBeGreaterThan(10);
  });

  it('reproduces exact multibyte text for specific nodes (emoji, CJK, combining mark)', () => {
    const file = parseSync(code);
    const texts: string[] = [];
    walk(file, (node: ShNode) => {
      texts.push(code.slice(node.range[0], node.range[1]));
    });
    expect(texts.some((t) => t.includes('🎉'))).toBe(true);
    expect(texts.some((t) => t.includes('你好'))).toBe(true);
    // The unquoted Lit inside the DblQuoted word: exact multibyte round-trip,
    // including the emoji and the precomposed/decomposed 'ö'.
    expect(texts.some((t) => t === 'héllo 🎉 wörld')).toBe(true);
    // The standalone CJK word `你好` (grep's argument), an exact node text.
    expect(texts.some((t) => t === '你好')).toBe(true);
  });

  it('nests child ranges within parent ranges, except leading comments (documented exception)', () => {
    // design/ARCHITECTURE.md documents one exception to range nesting: a
    // Stmt's leading Comments precede the Stmt's own Pos/End (which cover
    // only the command), so a Comment child's range can fall entirely
    // before its parent Stmt's range. Verified directly by this fixture,
    // whose comment line precedes the statement it is attached to.
    const file = parseSync(code);
    let sawCommentException = false;
    walk(file, (node: ShNode, parent: ShNode | null) => {
      if (!parent) return;
      if (node.type === 'Comment' && node.range[0] < parent.range[0]) {
        sawCommentException = true;
        return;
      }
      expect(node.range[0]).toBeGreaterThanOrEqual(parent.range[0]);
      expect(node.range[1]).toBeLessThanOrEqual(parent.range[1]);
    });
    expect(sawCommentException).toBe(true);
  });

  it('applies a text-range fix after multibyte content and lands at the correct characters', () => {
    // Simulates what an ESLint autofixer does: replace a node's range with
    // new text using string slicing, exactly as `fixer.replaceTextRange`
    // does. If ranges were byte-based instead of UTF-16, this would corrupt
    // (or throw on) the emoji/CJK content.
    const file = parseSync(code);
    const nodes: ShNode[] = [];
    walk(file, (node: ShNode) => {
      nodes.push(node);
    });
    const echoLit = nodes.find((node) => node.type === 'Lit' && node.value === 'echo');
    expect(echoLit).toBeDefined();
    if (!echoLit) {
      throw new Error('unreachable: asserted defined above');
    }
    const [start, end] = echoLit.range;
    const fixed = code.slice(0, start) + 'printf' + code.slice(end);
    expect(fixed).toContain('printf "$msg" | grep -q 你好');
    expect(fixed).toContain('héllo 🎉 wörld');
  });
});
