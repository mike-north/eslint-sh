/**
 * `sh/prefer-local` regression tests for
 * https://github.com/mike-north/eslint-sh/issues/221 (criterion 3): an
 * `allowPattern` with a nested repetition is a configuration error raised in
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

const lint = (allowPattern: string, code: string) =>
  verifyShell(code, {
    filename: 'test.bash',
    rules: { 'sh/prefer-local': ['error', { allowPattern }] },
  });

describe('issue #221: sh/prefer-local guards its allowPattern option', () => {
  it("rejects the issue's pattern in well under a second on the issue's input", () => {
    const outcome = timed(() => lint(NESTED_PATTERN, `f(){ ${LONG_NAME}=1; }\n`));
    expect(outcome.ms).toBeLessThan(TIME_LIMIT_MS);
    expect(outcome.ok).toBe(false);
    expect(outcome.ok ? undefined : String(outcome.error)).toContain(
      'sh/prefer-local: `allowPattern` ("^([A-Z]+_?)*_KEY$") repeats ([A-Z]+_?) with `*`',
    );
  }, 30_000);

  it('rejects an invalid allowPattern with the same message as before the guard', () => {
    expect(() => lint('(unclosed', 'f(){ x=1; }\n')).toThrow(
      'sh/prefer-local: `allowPattern` must be a valid regular expression; got "(unclosed".',
    );
  });

  it("the docs' safe rewrite runs fast on the same input and allows only the matching name", () => {
    const outcome = timed(() => lint(SAFE_PATTERN, `f(){ ${LONG_NAME}=1; API_KEY=1; }\n`));
    expect(outcome.ms).toBeLessThan(TIME_LIMIT_MS);
    // `f(){ ` is 5 units, so the long name starts at column 6. `API_KEY` matches the pattern.
    expect(
      outcome.ok
        ? outcome.result.map(({ ruleId, line, column }) => [ruleId, line, column])
        : outcome.error,
    ).toEqual([['sh/prefer-local', 1, 6]]);
  });
});
