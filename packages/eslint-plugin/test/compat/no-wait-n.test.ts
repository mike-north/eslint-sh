/**
 * `sh/compat/no-wait-n` fixtures in the compat discipline of design/RULES.md:
 * (a) `wait -n` under a target that lacks it reports, (b) the same under a
 * target that has it is clean, (c) the suggested `wait "$pid"` and every `-n`
 * that is not `wait`'s option are clean. Expected values are written by hand:
 * the report is the option word, and the gate is Bash 4.3 (Bash NEWS for 4.3;
 * proven by the `wait-n` probe).
 */
import { describe } from 'vitest';
import { noWaitN } from '../../src/rules/compat/no-wait-n.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', shellVersion: '3.2' } as const;

/** One report on line 1, columns `column`..`endColumn`. */
function reported(column: number, endColumn: number, target = 'bash 3.2') {
  return {
    messageId: 'waitNext',
    data: { required: 'bash 4.3 or newer', target },
    line: 1,
    column,
    endLine: 1,
    endColumn,
  };
}

describe('sh/compat/no-wait-n', () => {
  runShellRuleTests('compat/no-wait-n', noWaitN, {
    valid: [
      { name: '(b) bash 4.3', code: 'wait -n\n', languageOptions: { shellVersion: '4.3' } },
      { name: '(b) shellVersion unset', code: 'wait -n\n' },
      { name: '(c) the suggested wait on a PID', code: 'wait "$pid"\n', languageOptions: BASH_3_2 },
      { name: 'a bare wait', code: 'wait\n', languageOptions: BASH_3_2 },
      { name: 'another option', code: 'wait -f "$pid"\n', languageOptions: BASH_3_2 },
      {
        name: 'the value of -p is not an option',
        code: 'wait -p n 1\n',
        languageOptions: BASH_3_2,
      },
      { name: 'after --', code: 'wait -- -n\n', languageOptions: BASH_3_2 },
      { name: 'after an operand', code: 'wait %1 -n\n', languageOptions: BASH_3_2 },
      {
        name: '-n of another command',
        code: 'echo wait -n\nsleep -n\n',
        languageOptions: BASH_3_2,
      },
      { name: 'in quotes', code: "echo 'wait -n'\n", languageOptions: BASH_3_2 },
    ],
    invalid: [
      {
        name: '(a) wait -n at bash 3.2',
        code: 'wait -n\n',
        languageOptions: BASH_3_2,
        errors: [reported(6, 8)],
      },
      {
        name: '(a) inside a cluster, at bash 4.2',
        code: 'wait -fn\n',
        languageOptions: { shellVersion: '4.2' },
        errors: [reported(6, 9, 'bash 4.2')],
      },
      {
        name: '(a) after -p name',
        code: 'wait -p id -n\n',
        languageOptions: BASH_3_2,
        errors: [reported(12, 14)],
      },
      {
        name: '(a) through the builtin wrapper',
        code: 'builtin wait -n\n',
        languageOptions: BASH_3_2,
        errors: [reported(14, 16)],
      },
      {
        name: '(a) posix, any version',
        code: 'wait -n\n',
        languageOptions: { dialect: 'posix', shellVersion: '5.2' },
        errors: [reported(6, 8, 'POSIX sh')],
      },
      {
        name: '(a) multibyte text before the option keeps the column in UTF-16 units',
        code: 'echo "🎉 日本"; wait -n # é\n',
        languageOptions: BASH_3_2,
        errors: [reported(20, 22)],
      },
    ],
  });
});
