/**
 * `sh/compat/no-globstar` fixtures in the compat discipline of
 * design/RULES.md: (a) `shopt -s globstar` under a target that lacks it
 * reports, (b) the same under a target that has it is clean, (c) the
 * suggested `find` and every `shopt` that does not turn the option on are
 * clean. Expected values are written by hand: the report is the `globstar`
 * word, and the gate is Bash 4.0 (Bash NEWS for 4.0; proven by the
 * `globstar` probe).
 */
import { describe } from 'vitest';
import { noGlobstar } from '../../src/rules/compat/no-globstar.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', shellVersion: '3.2' } as const;

/** One report on line 1, columns `column`..`endColumn`. */
function reported(column: number, endColumn: number, target = 'bash 3.2') {
  return {
    messageId: 'globstar',
    data: { required: 'bash 4.0 or newer', target },
    line: 1,
    column,
    endLine: 1,
    endColumn,
  };
}

describe('sh/compat/no-globstar', () => {
  runShellRuleTests('compat/no-globstar', noGlobstar, {
    valid: [
      {
        name: '(b) bash 4.0',
        code: 'shopt -s globstar\n',
        languageOptions: { shellVersion: '4.0' },
      },
      { name: '(b) shellVersion unset', code: 'shopt -s globstar\n' },
      {
        name: '(c) the suggested find',
        code: "find dir -name '*.txt'\n",
        languageOptions: BASH_3_2,
      },
      { name: 'turning it off', code: 'shopt -u globstar\n', languageOptions: BASH_3_2 },
      { name: '-s beside -u', code: 'shopt -su globstar\n', languageOptions: BASH_3_2 },
      {
        name: 'querying it',
        code: 'shopt globstar\nshopt -q globstar\n',
        languageOptions: BASH_3_2,
      },
      { name: '-o names set -o options', code: 'shopt -so globstar\n', languageOptions: BASH_3_2 },
      { name: 'another option', code: 'shopt -s extglob nullglob\n', languageOptions: BASH_3_2 },
      { name: 'a name that is not static', code: 'shopt -s "$opt"\n', languageOptions: BASH_3_2 },
      { name: 'in quotes', code: "echo 'shopt -s globstar'\n", languageOptions: BASH_3_2 },
    ],
    invalid: [
      {
        name: '(a) at bash 3.2',
        code: 'shopt -s globstar\n',
        languageOptions: BASH_3_2,
        errors: [reported(10, 18)],
      },
      {
        name: '(a) after another option name',
        code: 'shopt -s extglob globstar\n',
        languageOptions: BASH_3_2,
        errors: [reported(18, 26)],
      },
      {
        name: '(a) through the builtin wrapper',
        code: 'builtin shopt -s globstar\n',
        languageOptions: BASH_3_2,
        errors: [reported(18, 26)],
      },
      {
        name: '(a) posix, any version',
        code: 'shopt -s globstar\n',
        languageOptions: { dialect: 'posix', shellVersion: '5.2' },
        errors: [reported(10, 18, 'POSIX sh')],
      },
      {
        name: '(a) multibyte text before the option keeps the column in UTF-16 units',
        code: 'echo "🎉 日本"; shopt -s globstar # é\n',
        languageOptions: BASH_3_2,
        errors: [reported(24, 32)],
      },
    ],
  });
});
