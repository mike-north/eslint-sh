/**
 * `sh/compat/no-lastpipe-semantics` fixtures in the compat discipline of
 * design/RULES.md: (a) `shopt -s lastpipe` under a target that lacks it
 * (Bash 4.2, per Bash NEWS) reports, (b) under one that has it is clean, (c)
 * the suggested alternative (process substitution) is clean. Expected values
 * are written by hand: the report is the `lastpipe` operand.
 */
import { describe, expect, it } from 'vitest';
import { noLastpipeSemantics } from '../../src/rules/compat/no-lastpipe-semantics.js';
import { runShellRuleTests } from '../rule-tester.js';
import { verifyShell } from '../helpers.js';

const BASH_3_2 = { dialect: 'bash', minBashVersion: '3.2' } as const;

/** One report on `line`, columns `column`..`endColumn`. */
function reported(target: string, line: number, column: number, endColumn: number) {
  return {
    messageId: 'lastpipe',
    data: { required: 'bash 4.2 or newer', target },
    line,
    column,
    endLine: line,
    endColumn,
  };
}

const PROCESS_SUBSTITUTION = 'while read -r line; do total=$line; done < <(cmd)\n';

describe('sh/compat/no-lastpipe-semantics', () => {
  runShellRuleTests('compat/no-lastpipe-semantics', noLastpipeSemantics, {
    valid: [
      {
        name: '(b) bash 4.2',
        code: 'shopt -s lastpipe\n',
        languageOptions: { minBashVersion: '4.2' },
      },
      {
        name: '(b) bash 5.2',
        code: 'shopt -s lastpipe\n',
        languageOptions: { minBashVersion: '5.2' },
      },
      { name: '(b) minBashVersion unset', code: 'shopt -s lastpipe\n' },
      { name: '(c) process substitution', code: PROCESS_SUBSTITUTION, languageOptions: BASH_3_2 },
      { name: 'unsetting the option', code: 'shopt -u lastpipe\n', languageOptions: BASH_3_2 },
      { name: 'querying the option', code: 'shopt lastpipe\n', languageOptions: BASH_3_2 },
      { name: 'another option', code: 'shopt -s nullglob\n', languageOptions: BASH_3_2 },
      {
        name: 'set -o names are a different namespace',
        code: 'shopt -so lastpipe\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'lastpipe as an argument to another command',
        code: 'echo -s lastpipe\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'a dynamic option name cannot be read',
        code: 'shopt -s "$opt"\n',
        languageOptions: BASH_3_2,
      },
    ],
    invalid: [
      {
        name: '(a) shopt -s lastpipe at bash 3.2',
        code: 'shopt -s lastpipe\n',
        languageOptions: BASH_3_2,
        errors: [reported('bash 3.2', 1, 10, 18)],
      },
      {
        name: '(a) bash 4.1 is older than 4.2',
        code: 'shopt -s lastpipe\n',
        languageOptions: { minBashVersion: '4.1' },
        errors: [reported('bash 4.1', 1, 10, 18)],
      },
      {
        name: '(a) -s in a cluster and with other options listed',
        code: 'shopt -sq nullglob lastpipe\n',
        languageOptions: BASH_3_2,
        errors: [reported('bash 3.2', 1, 20, 28)],
      },
      {
        name: '(a) through the builtin wrapper',
        code: 'builtin shopt -s lastpipe\n',
        languageOptions: BASH_3_2,
        errors: [reported('bash 3.2', 1, 18, 26)],
      },
      {
        name: '(a) posix, any version, with POSIX-only advice',
        code: 'shopt -s lastpipe\n',
        languageOptions: { dialect: 'posix' },
        errors: [
          {
            messageId: 'lastpipePosix',
            data: { required: 'bash 4.2 or newer', target: 'POSIX sh' },
            line: 1,
            column: 10,
            endLine: 1,
            endColumn: 18,
          },
        ],
      },
      {
        name: '(a) multibyte text before the command keeps the column in UTF-16 units',
        code: 'echo "🎉 日本 é"; shopt -s lastpipe\n',
        languageOptions: BASH_3_2,
        errors: [reported('bash 3.2', 1, 27, 35)],
      },
    ],
  });
});

describe('sh/compat/no-lastpipe-semantics message text', () => {
  const message = (languageOptions: Record<string, string>) =>
    verifyShell('shopt -s lastpipe\n', {
      languageOptions,
      rules: { 'sh/compat/no-lastpipe-semantics': 'error' },
    }).map(({ message: text }) => text);

  it('suggests process substitution for a Bash target', () => {
    expect(message({ dialect: 'bash', minBashVersion: '3.2' })).toEqual([
      '`shopt -s lastpipe` needs bash 4.2 or newer, but this file must support bash 3.2. Keep the loop in the current shell by feeding it with process substitution instead, for example `while read -r line; do …; done < <(cmd)`.',
    ]);
  });

  it('suggests a temporary file or here-document, not process substitution, for POSIX sh', () => {
    expect(message({ dialect: 'posix' })).toEqual([
      '`shopt -s lastpipe` needs bash 4.2 or newer, but this file must support POSIX sh. Process substitution is not POSIX either; keep the loop in the current shell by writing the output to a temporary file and reading that, for example `cmd > "$tmp"` then `while read -r line; do …; done < "$tmp"`, or by feeding the loop a here-document.',
    ]);
  });
});
