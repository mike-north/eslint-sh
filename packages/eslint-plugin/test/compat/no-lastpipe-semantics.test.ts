/**
 * `sh/compat/no-lastpipe-semantics` fixtures in the compat discipline of
 * design/RULES.md: (a) `shopt -s lastpipe` under a target that lacks it
 * (Bash 4.2, per Bash NEWS) reports, (b) under one that has it is clean, (c)
 * the suggested alternative (process substitution) is clean. Expected values
 * are written by hand: the report is the `lastpipe` operand.
 */
import { describe } from 'vitest';
import { noLastpipeSemantics } from '../../src/rules/compat/no-lastpipe-semantics.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', shellVersion: '3.2' } as const;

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
        languageOptions: { shellVersion: '4.2' },
      },
      {
        name: '(b) bash 5.2',
        code: 'shopt -s lastpipe\n',
        languageOptions: { shellVersion: '5.2' },
      },
      { name: '(b) shellVersion unset', code: 'shopt -s lastpipe\n' },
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
        languageOptions: { shellVersion: '4.1' },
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
        name: '(a) posix, any version',
        code: 'shopt -s lastpipe\n',
        languageOptions: { dialect: 'posix', shellVersion: '5.2' },
        errors: [reported('POSIX sh', 1, 10, 18)],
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
