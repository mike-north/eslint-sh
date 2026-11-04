/**
 * `sh/compat/no-printf-time-format` fixtures in the compat discipline of
 * design/RULES.md: (a) a `%(fmt)T` format under a target that lacks it
 * reports, (b) the same under a target that has it is clean, (c) the
 * suggested `date '+fmt'` and look-alikes (an escaped `%%`, the text in
 * another command or argument) are clean. Expected values are written by
 * hand: the report is the format word, and the gate is Bash 4.2 (Bash NEWS
 * for 4.2; proven by the `printf-time` probe).
 */
import { describe } from 'vitest';
import { noPrintfTimeFormat } from '../../src/rules/compat/no-printf-time-format.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', shellVersion: '3.2' } as const;

/** One report on line 1, columns `column`..`endColumn`. */
function reported(format: string, column: number, endColumn: number, target = 'bash 3.2') {
  return {
    messageId: 'printfTime',
    data: { format, required: 'bash 4.2 or newer', target },
    line: 1,
    column,
    endLine: 1,
    endColumn,
  };
}

describe('sh/compat/no-printf-time-format', () => {
  runShellRuleTests('compat/no-printf-time-format', noPrintfTimeFormat, {
    valid: [
      {
        name: '(b) bash 4.2',
        code: "printf '%(%Y)T\\n' 0\n",
        languageOptions: { shellVersion: '4.2' },
      },
      { name: '(b) shellVersion unset', code: "printf '%(%Y)T\\n' 0\n" },
      { name: '(c) the suggested date', code: "date '+%Y'\n", languageOptions: BASH_3_2 },
      { name: 'an escaped percent sign', code: "printf '%%(%Y)T\\n'\n", languageOptions: BASH_3_2 },
      {
        name: 'no T after the parentheses',
        code: "printf '%(%Y)s\\n' x\n",
        languageOptions: BASH_3_2,
      },
      {
        name: 'the text as an argument, not the format',
        code: "printf '%s\\n' '%(%Y)T'\n",
        languageOptions: BASH_3_2,
      },
      { name: 'the text in another command', code: "echo '%(%Y)T'\n", languageOptions: BASH_3_2 },
      { name: 'a format that is not static', code: 'printf "$fmt" 0\n', languageOptions: BASH_3_2 },
      { name: 'printf with no format', code: 'printf\n', languageOptions: BASH_3_2 },
    ],
    invalid: [
      {
        name: '(a) %(%Y)T at bash 3.2',
        code: "printf '%(%Y)T\\n' 0\n",
        languageOptions: BASH_3_2,
        errors: [reported('%Y', 8, 18)],
      },
      {
        name: '(a) after -v name, at bash 4.1',
        code: "printf -v now '%(%F %T)T' -1\n",
        languageOptions: { shellVersion: '4.1' },
        errors: [reported('%F %T', 15, 26, 'bash 4.1')],
      },
      {
        name: '(a) with flags and a width',
        code: "printf '%-10(%H)T|'\n",
        languageOptions: BASH_3_2,
        errors: [reported('%H', 8, 20)],
      },
      {
        name: '(a) after --, through the builtin wrapper',
        code: "builtin printf -- '%(%s)T' -1\n",
        languageOptions: BASH_3_2,
        errors: [reported('%s', 19, 27)],
      },
      {
        name: '(a) posix, any version',
        code: "printf '%(%Y)T'\n",
        languageOptions: { dialect: 'posix', shellVersion: '5.2' },
        errors: [reported('%Y', 8, 16, 'POSIX sh')],
      },
      {
        name: '(a) multibyte text before the format keeps the column in UTF-16 units',
        code: "echo 🎉 日本; printf '%(%Y)T é'\n",
        languageOptions: BASH_3_2,
        errors: [reported('%Y', 20, 30)],
      },
    ],
  });
});
