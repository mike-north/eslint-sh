/**
 * `sh/compat/no-fd-variable` fixtures in the compat discipline of
 * design/RULES.md: (a) a `{varname}` redirection under a target that lacks it
 * reports, (b) the same under a target that has it is clean, (c) the
 * suggested fixed descriptor and every `{…}` look-alike are clean. Expected
 * values are written by hand: the report is the whole redirection, and the
 * gate is Bash 4.1 (Bash NEWS for 4.1; proven by the `fd-variable` probe).
 */
import { describe } from 'vitest';
import { noFdVariable } from '../../src/rules/compat/no-fd-variable.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', minBashVersion: '3.2' } as const;

/** One report on line 1, columns `column`..`endColumn`. */
function reported(name: string, target: string, column: number, endColumn: number) {
  return {
    messageId: 'fdVariable',
    data: { name, required: 'bash 4.1 or newer', target },
    line: 1,
    column,
    endLine: 1,
    endColumn,
  };
}

describe('sh/compat/no-fd-variable', () => {
  runShellRuleTests('compat/no-fd-variable', noFdVariable, {
    valid: [
      { name: '(b) bash 4.1', code: 'exec {fd}>out\n', languageOptions: { minBashVersion: '4.1' } },
      { name: '(b) minBashVersion unset', code: 'exec {fd}>out\n' },
      {
        name: '(c) a fixed descriptor',
        code: 'exec 3>out\necho hi >&3\nexec 3>&-\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'a {…} word apart from the redirection',
        code: 'echo {fd} >out\n',
        languageOptions: BASH_3_2,
      },
      { name: 'a brace group', code: '{ echo hi; } >out\n', languageOptions: BASH_3_2 },
      { name: 'in single quotes', code: "echo 'exec {fd}>out'\n", languageOptions: BASH_3_2 },
      { name: 'in double quotes', code: 'echo "exec {fd}>out"\n', languageOptions: BASH_3_2 },
    ],
    invalid: [
      {
        name: '(a) exec {fd}>out at bash 3.2',
        code: 'exec {fd}>out\n',
        languageOptions: BASH_3_2,
        errors: [reported('fd', 'bash 3.2', 6, 14)],
      },
      {
        name: '(a) closing a variable descriptor at bash 4.0',
        code: 'exec {log_fd}>&-\n',
        languageOptions: { minBashVersion: '4.0' },
        errors: [reported('log_fd', 'bash 4.0', 6, 17)],
      },
      {
        name: '(a) on an ordinary command',
        code: 'cat {in}<input\n',
        languageOptions: BASH_3_2,
        errors: [reported('in', 'bash 3.2', 5, 15)],
      },
      {
        name: '(a) multibyte text before the redirection keeps the column in UTF-16 units',
        code: 'echo "🎉 日本"; exec {fd}>"é.log"\n',
        languageOptions: BASH_3_2,
        errors: [reported('fd', 'bash 3.2', 20, 32)],
      },
    ],
  });
});
