/**
 * `sh/no-secret-flags` regression tests for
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
  verifyShell(code, { rules: { 'sh/no-secret-flags': ['error', { patterns }] } });

/** A flag-name pattern: the shared pattern with `--` after its `^`. */
const asFlag = (pattern: string) => `^--${pattern.slice(1)}`;

describe('issue #221: sh/no-secret-flags guards its patterns option', () => {
  it("rejects the issue's pattern in well under a second on the issue's input", () => {
    const outcome = timed(() => lint([asFlag(NESTED_PATTERN)], `cmd --${LONG_NAME}=v\n`));
    expect(outcome.ms).toBeLessThan(TIME_LIMIT_MS);
    expect(outcome.ok).toBe(false);
    expect(outcome.ok ? undefined : String(outcome.error)).toContain(
      'sh/no-secret-flags: `patterns[0]` ("^--([A-Z]+_?)*_KEY$") repeats ([A-Z]+_?) with `*`',
    );
  }, 30_000);

  it("the docs' safe rewrite runs fast on the same input and reports only the matching flag", () => {
    const outcome = timed(() =>
      lint([asFlag(SAFE_PATTERN)], `cmd --${LONG_NAME}=v --A_KEY=v --token=v\n`),
    );
    expect(outcome.ms).toBeLessThan(TIME_LIMIT_MS);
    // `cmd --` (6) + LONG_NAME (33) + `=v ` (3) puts `--A_KEY=v` at column 43, ending at 52.
    // `--token` does not match: the configured list replaces the default.
    expect(
      outcome.ok
        ? outcome.result.map(({ ruleId, column, endColumn }) => [ruleId, column, endColumn])
        : outcome.error,
    ).toEqual([['sh/no-secret-flags', 43, 52]]);
  });
});
