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
 *   1. `sh-ast`'s own `test/errors.test.ts` asserts the same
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
import path from 'node:path';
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

/**
 * Regression test for https://github.com/mike-north/eslint-sh/issues/36:
 * `ShellLanguage.parse`'s fatal message text used to embed mvdan/sh's own
 * `<filename>:<line>:<col>:` prefix verbatim (`ShParseError.message` is that
 * formatted string as-is — see `sh-ast`'s `parse.ts`), duplicating the
 * position ESLint already renders from `FileError.line`/`.column`, and
 * exposing the (often sandbox-absolute) `file.path` a second time inside
 * the message body. `toFileError`'s `stripPositionPrefix` strips that
 * prefix; this test proves the duplication is gone for an *absolute* path,
 * which is exactly the case that previously leaked a filesystem path into
 * message text (`npx eslint /abs/path/to/broken.sh` would otherwise show
 * that same absolute path twice).
 */
describe('fatal parse-error messages have no duplicated path:line:col prefix (issue #36)', () => {
  it('strips the duplicated prefix for an absolute filename, keeping the real position in line/column', () => {
    // ESLint's flat-config `files` glob matching only matches an absolute
    // `filename` that resolves under `process.cwd()` — a sandbox-absolute
    // path outside cwd (e.g. `/sandbox/abs/broken.sh`) fails config
    // matching entirely and never reaches `ShellLanguage.parse` at all
    // (ESLint instead reports "No matching configuration found"). Using a
    // real absolute path under cwd exercises the actual duplication this
    // issue describes — the same absolute-path leak `npx eslint
    // /abs/path/to/broken.sh` would otherwise show.
    const absoluteFilename = path.join(process.cwd(), 'broken.sh');
    const messages = verifyShell('if true; then\n', { filename: absoluteFilename });

    expect(messages).toHaveLength(1);
    const [message] = messages;
    expect(message.fatal).toBe(true);
    // Position is preserved exactly as mvdan/sh reports it (existing
    // behavior, criterion 2 — unchanged by this fix).
    expect(message.line).toBe(1);
    expect(message.column).toBe(10);
    // The message body contains the human-readable description only.
    expect(message.message).toContain('must be followed by a statement list');
    // ...and no longer contains the absolute path, nor any
    // `<anything>:<line>:<col>:` position prefix at all.
    expect(message.message).not.toContain(absoluteFilename);
    expect(message.message).not.toMatch(/^\S*:\d+:\d+:/);
  });

  it('negative: a filename containing regex metacharacters is still stripped correctly (not misinterpreted as a pattern)', () => {
    // `stripPositionPrefix` builds a `RegExp` from the filename via
    // `escapeRegExp`. Without that escaping, a filename like `test(1).sh`
    // (parens + a dot — both regex metacharacters) would either throw
    // (unbalanced group) or silently fail to match, leaving the duplicated
    // prefix in place. This proves the escaping does its job.
    const filenameWithMetacharacters = 'test(1).sh';
    const messages = verifyShell('if true; then\n', { filename: filenameWithMetacharacters });

    expect(messages).toHaveLength(1);
    const [message] = messages;
    expect(message.fatal).toBe(true);
    expect(message.message).toContain('must be followed by a statement list');
    expect(message.message).not.toContain(filenameWithMetacharacters);
    expect(message.message).not.toMatch(/^\S*:\d+:\d+:/);
  });
});
