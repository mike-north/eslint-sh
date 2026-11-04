/**
 * `sh/no-secret-env-reads` regression tests for
 * https://github.com/mike-north/eslint-sh/issues/221 (criterion 3): a
 * `patterns` entry with a nested repetition is a configuration error raised in
 * well under a second, where before the guard the issue's input took seconds.
 * Columns are derived by hand: one-based, in UTF-16 code units.
 *
 * @see ../src/rules/user-pattern.ts
 */
import { describe, expect, it } from 'vitest';
import { verifyShell } from './helpers.js';
import {
  LONG_NAME,
  NESTED_PATTERN,
  SAFE_PATTERN,
  TIME_LIMIT_MS,
  timed,
} from './user-pattern-timing.js';

const lint = (patterns: string[], code: string) =>
  verifyShell(code, { rules: { 'sh/no-secret-env-reads': ['error', { patterns }] } });

describe('issue #221: sh/no-secret-env-reads guards its patterns option', () => {
  it("rejects the issue's pattern in well under a second on the issue's input", () => {
    const outcome = timed(() => lint([NESTED_PATTERN], `echo "$${LONG_NAME}"\n`));
    expect(outcome.ms).toBeLessThan(TIME_LIMIT_MS);
    expect(outcome.ok).toBe(false);
    expect(outcome.ok ? undefined : String(outcome.error)).toContain(
      'sh/no-secret-env-reads: `patterns[0]` ("^([A-Z]+_?)*_KEY$") repeats ([A-Z]+_?) with `*`',
    );
  }, 30_000);

  it('names the offending entry when it is not the first', () => {
    expect(() => lint(['_PAT$', NESTED_PATTERN], 'echo "$X"\n')).toThrow('`patterns[1]`');
  });

  it("the docs' safe rewrite runs fast on the same input and reports only the matching name", () => {
    const keyName = `${'A'.repeat(32)}_KEY`;
    const outcome = timed(() =>
      lint([SAFE_PATTERN], `echo "$${LONG_NAME}" "$${keyName}" "$API_TOKEN"\n`),
    );
    expect(outcome.ms).toBeLessThan(TIME_LIMIT_MS);
    // `echo "` (6) + `$` + LONG_NAME (33) + `" "` (3) puts the second read at column 44.
    expect(
      outcome.ok
        ? outcome.result.map(({ ruleId, column, endColumn }) => [ruleId, column, endColumn])
        : outcome.error,
    ).toEqual([['sh/no-secret-env-reads', 44, 81]]);
  });
});
