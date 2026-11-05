/**
 * `sh/compat/no-append-all-redirect` fixtures in the compat discipline of
 * design/RULES.md: (a) `&>>` under a target that lacks it reports, (b) the
 * same under a target that has it is clean, (c) the suggested alternative
 * (`>> file 2>&1`) and every look-alike redirection are clean. Expected values
 * are written by hand: the report is the whole redirection, and the gate is
 * Bash 4.0 (Bash NEWS for 4.0; proven by the `redirect-amp-append` probe).
 */
import { describe } from 'vitest';
import { noAppendAllRedirect } from '../../src/rules/compat/no-append-all-redirect.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', minBashVersion: '3.2' } as const;

/** One report on line 1, columns `column`..`endColumn`, with its suggestion. */
function reported(column: number, endColumn: number, file: string, output: string) {
  return {
    messageId: 'appendAll',
    data: { required: 'bash 4.0 or newer', target: 'bash 3.2' },
    line: 1,
    column,
    endLine: 1,
    endColumn,
    suggestions: [{ messageId: 'useAppendRedirects', data: { file }, output }],
  };
}

describe('sh/compat/no-append-all-redirect', () => {
  runShellRuleTests('compat/no-append-all-redirect', noAppendAllRedirect, {
    valid: [
      { name: '(b) bash 4.0', code: 'a &>> log\n', languageOptions: { minBashVersion: '4.0' } },
      { name: '(b) minBashVersion unset', code: 'a &>> log\n' },
      { name: '(c) the suggested spelling', code: 'a >> log 2>&1\n', languageOptions: BASH_3_2 },
      { name: 'the two-way &> (in Bash 3.2)', code: 'a &> log\n', languageOptions: BASH_3_2 },
      { name: 'a plain append', code: 'a >> log\n', languageOptions: BASH_3_2 },
      { name: 'a stderr append', code: 'a 2>> log\n', languageOptions: BASH_3_2 },
      { name: 'a >& redirection', code: 'a >& log\n', languageOptions: BASH_3_2 },
      { name: '&>> in double quotes', code: 'echo "a &>> log"\n', languageOptions: BASH_3_2 },
      { name: '&>> in single quotes', code: "echo 'a &>> log'\n", languageOptions: BASH_3_2 },
    ],
    invalid: [
      {
        name: '(a) &>> at bash 3.2',
        code: 'a &>> log\n',
        languageOptions: BASH_3_2,
        errors: [reported(3, 10, 'log', 'a >> log 2>&1\n')],
      },
      {
        name: '(a) the rewrite keeps its place before a later redirection',
        code: 'a &>>"$log" 2>/dev/null\n',
        languageOptions: BASH_3_2,
        errors: [reported(3, 12, '"$log"', 'a >>"$log" 2>&1 2>/dev/null\n')],
      },
      {
        name: '(a) bash 3.9 is older than 4.0',
        code: 'a &>> log\n',
        languageOptions: { minBashVersion: '3.9' },
        errors: [
          {
            messageId: 'appendAll',
            data: { required: 'bash 4.0 or newer', target: 'bash 3.9' },
            line: 1,
            column: 3,
            endLine: 1,
            endColumn: 10,
            suggestions: [
              { messageId: 'useAppendRedirects', data: { file: 'log' }, output: 'a >> log 2>&1\n' },
            ],
          },
        ],
      },
      {
        name: '(a) multibyte text before and in the target keeps columns in UTF-16 units',
        code: 'echo "🎉" &>> "日本.log"; echo é\n',
        languageOptions: BASH_3_2,
        errors: [reported(11, 23, '"日本.log"', 'echo "🎉" >> "日本.log" 2>&1; echo é\n')],
      },
    ],
  });
});
