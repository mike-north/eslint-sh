/**
 * Tests for {@link parseSync} against the acceptance criteria in
 * https://github.com/mike-north/eslint-sh/issues/4 (criteria 1, 3, 4, 5).
 *
 * @see design/ARCHITECTURE.md — serialization contract, parse errors and dialects
 * @see design/PACKAGES.md §`@eslint-sh/bridge` — the public API under test
 */
import { describe, expect, it } from 'vitest';
import { parseSync, ShParseError } from '../src/index.js';

const sh = String.raw;

describe('parseSync — criterion 1: normalized tree shape', () => {
  it("returns a normalized tree where file.stmts[0].cmd.type === 'CallExpr' and cmd.args[0].parts[0] is Lit 'echo'", () => {
    const file = parseSync('echo hi');
    const cmd = file.stmts[0]?.cmd as {
      type: string;
      args: { parts: { type: string; value: string }[] }[];
    };
    expect(cmd.type).toBe('CallExpr');
    // Every normalized node also always carries `range`/`loc` (design/ARCHITECTURE.md's
    // "Normalized node shape"); toMatchObject checks the type/value pair the
    // acceptance criterion names without over-asserting on those.
    expect(cmd.args[0]?.parts[0]).toMatchObject({ type: 'Lit', value: 'echo' });
  });
});

describe('parseSync — criterion 3: parse errors carry real positions', () => {
  it("throws ShParseError with .line/.column/.filename matching mvdan's reported position for `if true; then\\n`", () => {
    expect.assertions(5);
    try {
      parseSync('if true; then\n', { filename: 'b.sh' });
    } catch (error) {
      expect(error).toBeInstanceOf(ShParseError);
      const parseError = error as ShParseError;
      // mvdan reports "b.sh:1:10: `then` must be followed by a statement list"
      // — verified directly against the shim; these are not 1:1 placeholders.
      expect(parseError.line).toBe(1);
      expect(parseError.column).toBe(10);
      expect(parseError.filename).toBe('b.sh');
      expect(parseError.message).toContain('must be followed by a statement list');
    }
  });

  it('does not report placeholder position 1:1 for an error later in the file', () => {
    expect.assertions(2);
    try {
      parseSync('echo one\necho two\nif true; then\n', { filename: 'c.sh' });
    } catch (error) {
      const parseError = error as ShParseError;
      expect(parseError.line).toBe(3);
      expect(parseError.column).toBe(10);
    }
  });
});

describe('parseSync — criterion 4: error-message escaping regression', () => {
  it('survives a double-quote character in the mvdan error message across the Go->JS boundary intact', () => {
    // Unclosed double quote: mvdan reports `reached EOF without closing quote `"``
    // (backtick-quoted `"` character). The spike's hand-rolled escaper only
    // handled `"`, `\`, and `\n` — this is a regression test for switching
    // the shim to encoding/json.Marshal for the whole result envelope.
    expect.assertions(3);
    try {
      parseSync(sh`echo "unterminated`, { filename: 'q.sh' });
    } catch (error) {
      const parseError = error as ShParseError;
      expect(parseError.message).toContain('"');
      expect(parseError.message).toBe('q.sh:1:6: reached EOF without closing quote `"`');
      // The quote character must be the literal U+0022, not a mangled escape.
      expect(parseError.message.includes(String.fromCharCode(0x22))).toBe(true);
    }
  });
});

describe('parseSync — criterion 5: dialect handling', () => {
  it.each(['bash', 'posix', 'mksh', 'bats', 'zsh'] as const)('accepts dialect %s', (dialect) => {
    const file = parseSync('echo hi', { dialect });
    expect(file.type).toBe('File');
  });

  it('throws for an unrecognized dialect name', () => {
    expect(() => parseSync('echo hi', { dialect: 'fish' as never })).toThrow();
  });

  it('does not throw ShParseError for an unrecognized dialect (no source position to report)', () => {
    expect.assertions(1);
    try {
      parseSync('echo hi', { dialect: 'fish' as never });
    } catch (error) {
      expect(error).not.toBeInstanceOf(ShParseError);
    }
  });

  it("parses `declare -A m` successfully under posix — version gating is a rule-layer concern, not the parser's", () => {
    const file = parseSync('declare -A m', { dialect: 'posix' });
    expect(file.stmts).toHaveLength(1);
  });
});
