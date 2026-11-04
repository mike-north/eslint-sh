/**
 * `sh/no-secret-env-reads` options: a read reports when its name matches any
 * one of the configured `patterns`, not all of them, and `allowedSinks` names
 * commands, so a command whose name is not static is never an allowed sink.
 *
 * Expected locations are derived by hand from each fixture's text: ESLint
 * lines and columns are one-based, columns count UTF-16 code units, and
 * `endColumn` is one past the last reported unit.
 *
 * @see design/RULES.md — Hygiene rules, `no-secret-flags` / `no-secret-env-reads`
 * @see packages/eslint-plugin/docs/rules/no-secret-env-reads.md
 */
import { describe } from 'vitest';
import { noSecretEnvReads } from '../src/rules/no-secret-env-reads.js';
import { runShellRuleTests } from './rule-tester.js';

/** One `secretEnvRead` report for `name` on line 1, spanning the one-based columns. */
function read(name: string, column: number, endColumn: number) {
  return { messageId: 'secretEnvRead', data: { name }, line: 1, column, endLine: 1, endColumn };
}

describe('sh/no-secret-env-reads options', () => {
  runShellRuleTests('no-secret-env-reads', noSecretEnvReads, {
    valid: [],
    invalid: [
      {
        name: 'a name matching one of several patterns reports',
        // `echo "` is 6 units, so `$A_KEY` spans columns 7–12.
        code: 'echo "$A_KEY"',
        options: [{ patterns: ['_PAT$', '_KEY$'] }],
        errors: [read('A_KEY', 7, 13)],
      },
      {
        name: 'a command with a dynamic name is not an allowed sink',
        // `"$cmd" login "` is 14 units, so `$VAULT_TOKEN` spans columns 15–26.
        code: '"$cmd" login "$VAULT_TOKEN"',
        options: [{ allowedSinks: ['vault'] }],
        errors: [read('VAULT_TOKEN', 15, 27)],
      },
    ],
  });
});
