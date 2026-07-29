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

  it('removes a whole-line disable-next-line directive that is the last line of the file (no trailing newline)', () => {
    const fixture = `echo hi\n# eslint-disable-next-line probe/noop -- unused`;

    const fixed = fixShell(fixture);

    expect(fixed).toBe('echo hi ');
    expect(fixed).not.toMatch(/\n\s*$/u);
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
});
