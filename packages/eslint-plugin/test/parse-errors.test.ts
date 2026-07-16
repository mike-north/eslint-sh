/**
 * Criterion 2 of https://github.com/mike-north/eslint-sh/issues/20: a parse
 * failure surfaces as a fatal ESLint lint message at mvdan/sh's *real*
 * reported line/column — not the retired spike's hardcoded `1:1`
 * (`spike/language.mjs`'s `parse()` returned `{ message, line: 1, column: 1
 * }` for every failure, discarding the actual position). `ShellLanguage`
 * fixes this by forwarding `ShParseError.line`/`.column` verbatim (see
 * `src/language/shell-language.ts`'s `toFileError`).
 *
 * The expected position (line 1, column 10) is not derived from this
 * package's own implementation — it is mvdan/sh's real reported position
 * for this exact fixture, independently verified two ways:
 *   1. `@eslint-sh/bridge`'s own `test/errors.test.ts` asserts the same
 *      `parseSync('if true; then\n', { filename: 'b.sh' })` throws
 *      `ShParseError` with `.line === 1` and `.column === 10`.
 *   2. design/ARCHITECTURE.md, "Parse errors and dialects", cites mvdan/sh's
 *      own formatted error text verbatim: `` b.sh:1:10: `then` must be
 *      followed by a statement list ``.
 *   3. Hand count of `if true; then` (ASCII, so byte column == UTF-16
 *      column): i=1 f=2 ' '=3 t=4 r=5 u=6 e=7 ;=8 ' '=9 t=10 — column 10 is
 *      the 't' that starts "then", exactly where mvdan/sh reports the
 *      "must be followed by a statement list" failure.
 *
 * @see design/ARCHITECTURE.md — "Parse errors and dialects"
 */
import { describe, expect, it } from 'vitest';
import { verifyShell } from './helpers.js';

// Plain (untagged) string literals here, not the `sh = String.raw` tag used
// elsewhere in this suite: these fixtures rely on `\n` *escape sequences*
// producing real newline characters, which `String.raw` would defeat (it
// preserves escapes verbatim — see the multibyte fixtures, which use real
// line breaks in the source instead of `\n` escapes for exactly this
// reason).
describe("parse failures surface at mvdan/sh's real position (criterion 2)", () => {
  it('reports a fatal message at line 1, column 10 for an unterminated if-clause', () => {
    const messages = verifyShell('if true; then\n', { filename: 'b.sh' });

    expect(messages).toHaveLength(1);
    const [message] = messages;
    expect(message.fatal).toBe(true);
    expect(message.line).toBe(1);
    expect(message.column).toBe(10);
    expect(message.message).toContain('then');
    expect(message.message).toContain('must be followed by a statement list');
  });

  it('negative: a well-formed fixture produces no fatal parse message', () => {
    const messages = verifyShell('if true; then\n  echo ok\nfi\n', { filename: 'ok.sh' });
    expect(messages.some((m) => m.fatal)).toBe(false);
  });
});
