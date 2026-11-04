/**
 * Criterion 3 of https://github.com/mike-north/eslint-sh/issues/20: a rule
 * reporting on a node that comes *after* emoji/CJK content on the same
 * source line yields the correct ESLint UTF-16 line/column position — not
 * a byte-counted one. Multibyte fixtures (emoji, CJK) are a mandatory,
 * permanent part of this suite per ENG_TEAM_INSTRUCTIONS.md and
 * design/MILESTONES.md.
 *
 * Expected columns below are hand-derived from the fixture text and the
 * UTF-16 column rule (design/ARCHITECTURE.md, "Byte→UTF-16 conversion"),
 * never from running the implementation:
 *
 *   fixture: `echo "🎉" 你好`
 *   column:   123456778910111213
 *             e c h o _ " 🎉 🎉 " _ 你  好
 *
 * `🎉` is U+1F389 — outside the BMP, so it is a UTF-16 *surrogate pair*
 * (`"🎉".length === 2` in JS), occupying columns 7 and 8. `你`/`好` are both
 * within the BMP (one UTF-16 code unit each, `"你好".length === 2`). Column
 * numbering is 1-based (`ShellLanguage.columnStart === 1`).
 *
 * @see design/ARCHITECTURE.md — "Normalized node shape" and "Byte→UTF-16 conversion"
 */
import { describe, expect, it } from 'vitest';
import type { ShellNode as ShNode, ShellNodeOf } from '../src/index.js';
import { verifyShell } from './helpers.js';

const sh = String.raw;

const fixture = sh`echo "🎉" 你好
`;

const multibyteProbeRule = {
  create(context: { report: (descriptor: { node: ShNode; message: string }) => void }) {
    return {
      Lit(node: ShellNodeOf<'Lit'>) {
        context.report({ node, message: `lit:${node.value}` });
      },
    };
  },
};

describe('UTF-16 line/column positions through real ESLint reporting (criterion 3)', () => {
  it('reports the emoji Lit (inside the double-quoted word) at column 7 — a surrogate pair', () => {
    const messages = verifyShell(fixture, {
      plugins: { probe: { rules: { 'multibyte-probe': multibyteProbeRule } } },
      rules: { 'probe/multibyte-probe': 'error' },
    });

    const emojiMessage = messages.find((m) => m.message === 'lit:🎉');
    expect(emojiMessage).toBeDefined();
    expect(emojiMessage?.line).toBe(1);
    expect(emojiMessage?.column).toBe(7);
    // End column accounts for the surrogate pair's UTF-16 length (2), not 1
    // byte or 1 codepoint: 7 + 2 = 9, landing exactly on the closing quote.
    expect(emojiMessage?.endColumn).toBe(9);
  });

  it('reports the CJK Lit (after the quoted emoji word) at column 11 — unaffected by the surrogate pair', () => {
    const messages = verifyShell(fixture, {
      plugins: { probe: { rules: { 'multibyte-probe': multibyteProbeRule } } },
      rules: { 'probe/multibyte-probe': 'error' },
    });

    const cjkMessage = messages.find((m) => m.message === 'lit:你好');
    expect(cjkMessage).toBeDefined();
    expect(cjkMessage?.line).toBe(1);
    expect(cjkMessage?.column).toBe(11);
    // Two BMP characters, one UTF-16 unit each: 11 + 2 = 13.
    expect(cjkMessage?.endColumn).toBe(13);
  });

  it('code.slice(range) reproduces the exact multibyte source text for both Lits', () => {
    // Sanity cross-check using the range ESLint's sourceCode exposes,
    // independent of the line/column assertions above.
    const echoArgRanges: [number, number][] = [];
    const rangeProbeRule = {
      create() {
        return {
          Lit(node: ShNode) {
            if (node.type === 'Lit' && (node.value === '🎉' || node.value === '你好')) {
              echoArgRanges.push(node.range);
            }
          },
        };
      },
    };
    verifyShell(fixture, {
      plugins: { probe: { rules: { 'range-probe': rangeProbeRule } } },
      rules: { 'probe/range-probe': 'error' },
    });
    expect(echoArgRanges).toHaveLength(2);
    for (const [start, end] of echoArgRanges) {
      const text = fixture.slice(start, end);
      expect(['🎉', '你好']).toContain(text);
    }
  });
});
