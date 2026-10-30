/**
 * Regression tests for
 * https://github.com/mike-north/eslint-sh/issues/64, criterion (7):
 * "Whole-line unused-directive autofix removes the line entirely."
 *
 * Before the fix, `eslint --fix` on a script whose unused disable-directive
 * comment is alone on its own line produced a stray whitespace-only line —
 * reproduced below via a real `eslint` 10 `Linter.verifyAndFix()` run (not a
 * hand-built approximation of the fixer pipeline) with
 * `reportUnusedDisableDirectives: 'error'`: ESLint core's
 * `apply-disable-directives.js` (`createDirectiveRemoval`) always replaces
 * the *reported* directive range with a single literal `" "`, and the bare
 * comment range left the surrounding newlines untouched, so the fixed output
 * kept an extra line containing only that one space
 * (`"echo hi\n \necho bye\n"`) — verified manually against the pre-fix
 * `ShellSourceCode.getDisableDirectives()` (bare `node: comment`) before
 * widening the reported range in `shell-source-code.ts`.
 *
 * @see ../src/language/shell-source-code.ts — `computeUnusedDirectiveFixRange`/
 *   `withUnusedDirectiveFixRange`, the fix this suite backs
 * @see ./directives.test.ts — criterion 3's `reportUnusedDisableDirectives`
 *   coverage (unused-directive *detection*, not the autofix output this
 *   suite covers)
 */
import { Linter } from 'eslint';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import shPlugin from '../src/index.js';

const sh = String.raw;

const noop = {
  meta: { type: 'problem' as const, schema: [] },
  create() {
    return {};
  },
};

const noopPlugins = { probe: { rules: { noop } } };

/**
 * Runs a real `eslint` 10 `Linter.verifyAndFix()` with
 * `reportUnusedDisableDirectives: 'error'` and a single always-unused
 * `probe/noop` rule available to reference from a directive — the exact
 * pipeline `eslint --fix` drives end to end.
 */
function fixShell(code: string): string {
  const linter = new Linter();
  const result = linter.verifyAndFix(
    code,
    {
      files: ['**/*.sh'],
      plugins: { sh: shPlugin, ...noopPlugins },
      language: 'sh/sh',
      linterOptions: { reportUnusedDisableDirectives: 'error' },
      rules: { 'probe/noop': 'error' },
    },
    { filename: 'test.sh' },
  );
  return result.output;
}

describe('criterion 7: an unused disable-directive comment alone on its own line is removed entirely by --fix', () => {
  it('removes a disable-next-line directive with no residual blank/whitespace-only line', () => {
    const fixture = sh`echo hi
# eslint-disable-next-line probe/noop -- unused
echo bye
`;

    const fixed = fixShell(fixture);

    // Exactly two lines, not three: the directive's own line is gone. The
    // single leading space before "echo bye" is ESLint core's hardcoded
    // unused-directive replacement text landing as harmless leading
    // whitespace (shell ignores it) instead of an entire line of its own —
    // see `withUnusedDirectiveFixRange`'s doc comment.
    expect(fixed).toBe(sh`echo hi
 echo bye
`);
    // The specific pre-fix regression: no line containing only whitespace.
    expect(fixed.split('\n').some((line) => line.length > 0 && line.trim() === '')).toBe(false);
  });

  it('removes an indented disable-next-line directive inside a block with no residual blank line', () => {
    const fixture = sh`if true; then
  # eslint-disable-next-line probe/noop -- unused
  echo hi
fi
`;

    const fixed = fixShell(fixture);

    expect(fixed.split('\n').some((line) => line.length > 0 && line.trim() === '')).toBe(false);
    // Shell ignores leading whitespace before a command — the extra
    // indentation the widened fix range leaves behind changes nothing about
    // what this script does.
    expect(fixed.replace(/^[ \t]+/gmu, '')).toBe(sh`if true; then
echo hi
fi
`);
  });

  it("known limitation: leaves a whitespace-only trailing line for a directive that is the file's last line with no trailing newline, rather than risk corrupting whatever precedes it", () => {
    // `computeUnusedDirectiveFixRange` never widens *backward* (see its doc
    // comment's "Backward widening" section) — joining this line into the
    // previous one from text alone can't be proven safe in general (a
    // heredoc terminator immediately above is the sharpest counterexample;
    // see the heredoc test below). So this one case — the directive is the
    // very last line, with no trailing newline for a forward widen to use
    // either — keeps the bare (non-widened) range, and ESLint core's
    // hardcoded single-space replacement lands as its own trailing,
    // whitespace-only line.
    const fixture = `echo hi\n# eslint-disable-next-line probe/noop -- unused`;

    const fixed = fixShell(fixture);

    expect(fixed).toBe('echo hi\n ');
  });

  it('does not widen the fix range for a directive trailing real code on the same line (disable-line form)', () => {
    const fixture = sh`echo hi # eslint-disable-line probe/noop -- unused
echo bye
`;

    const fixed = fixShell(fixture);

    // Existing, already-correct behavior: only the comment itself is
    // replaced with a single space (added to the existing space already
    // separating "echo hi" from the comment, hence two trailing spaces);
    // "echo bye" stays on its own, unindented line — the fix range is
    // never widened here because real code (`echo hi`) precedes the
    // directive on the same line.
    expect(fixed).toBe('echo hi  \necho bye\n');
  });

  it('handles a multibyte justification alongside the removed directive with no residual blank line', () => {
    const fixture = sh`echo hi # 説明
# eslint-disable-next-line probe/noop -- 説明 🎉
echo bye
`;

    const fixed = fixShell(fixture);

    expect(fixed).toBe(sh`echo hi # 説明
 echo bye
`);
    expect(fixed.split('\n').some((line) => line.length > 0 && line.trim() === '')).toBe(false);
  });

  it('removes a disable-next-line directive with no residual whitespace-only line on CRLF (Windows-style) line endings', () => {
    // Pre-fix, `computeUnusedDirectiveFixRange` only recognized a bare '\n'
    // as "a newline follows the comment". On CRLF input the character right
    // after the comment is '\r', so the forward-widen check missed it
    // entirely, fell through to the (also CRLF-unaware) backward branch, and
    // left a whitespace-only "\r " line instead of removing the directive's
    // line cleanly.
    const fixture = 'echo hi\r\n# eslint-disable-next-line probe/noop -- unused\r\necho bye\r\n';

    const fixed = fixShell(fixture);

    expect(fixed).toBe('echo hi\r\n echo bye\r\n');
    expect(fixed.split(/\r\n|\r|\n/u).some((line) => line.length > 0 && line.trim() === '')).toBe(
      false,
    );
  });

  it('does not merge an escaped line continuation into the following statement when removing an unused directive', () => {
    // If the physical line right before the directive's own line ends in an
    // unescaped continuation backslash, the directive's line isn't a fresh
    // statement — it's a continuation of the previous logical line — and the
    // newline right after the comment is what finally closes that logical
    // line. Forward-widening across it (pre-fix) spliced the following
    // statement into the still-open one: this exact fixture autofixed from
    // printing `<hi>` then `bye` to printing `<hi>`, `<echo>`, `<bye>`
    // (`echo` and `bye` became extra `printf` arguments).
    const fixture = sh`printf '<%s>\n' hi \
# eslint-disable-next-line probe/noop -- unused
echo bye
`;

    const fixed = fixShell(fixture);

    // No widening occurs here (the bare range is kept): the forced space
    // lands on its own line, same as the pre-widening-fix behavior for a
    // plain directive — but the continuation and the following statement
    // are both left intact.
    expect(fixed).toBe(sh`printf '<%s>\n' hi \
 
echo bye
`);
    const output = execFileSync('bash', ['-c', fixed]).toString();
    expect(output).toBe('<hi>\nbye\n');
  });

  it("does not corrupt a preceding heredoc terminator when the unused directive is the file's last line with no trailing newline", () => {
    // Backward widening (removed entirely — see `computeUnusedDirectiveFixRange`'s
    // doc comment) would have joined this directive's line into the `EOF`
    // terminator line above it, respelling the terminator `"EOF "` (a
    // trailing space bash's heredoc terminator match rejects) and leaving
    // bash to read past end-of-file looking for a delimiter it will never
    // find.
    const fixture = sh`cat <<EOF
body
EOF
# eslint-disable-next-line probe/noop -- unused`;

    const fixed = fixShell(fixture);

    // The heredoc terminator is untouched; only the bare directive range is
    // replaced (documented limitation: this leaves a trailing whitespace-only
    // "line" with no terminator of its own, same as the plain last-line
    // case above).
    expect(fixed).toBe(sh`cat <<EOF
body
EOF
 `);
    const output = execFileSync('bash', ['-c', fixed]).toString();
    expect(output).toBe('body\n');
  });

  it('known limitation: leaves a whitespace-only line for a directive with a trailing newline but no real content after it', () => {
    // A trailing line terminator with nothing following it (EOF right after)
    // has no "next line" for the forced space to land on as harmless
    // leading whitespace, so forward widening is skipped here too.
    const fixture = 'echo hi\n# eslint-disable-next-line probe/noop -- unused\n';

    const fixed = fixShell(fixture);

    expect(fixed).toBe('echo hi\n \n');
  });
});
