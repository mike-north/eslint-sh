/**
 * `sh/compat/no-case-fallthrough` fixtures in the compat discipline of
 * design/RULES.md: (a) `;&` and `;;&` under a target that lacks them report,
 * (b) the same under a target that has them is clean, (c) the suggested
 * rewrite (`;;` and a second `case`) and look-alikes are clean. Expected
 * values are written by hand: the report is the terminator, and the gate is
 * Bash 4.0 (Bash NEWS for 4.0; proven by the `case-fallthrough` and
 * `case-resume` probes).
 */
import { describe } from 'vitest';
import { noCaseFallthrough } from '../../src/rules/compat/no-case-fallthrough.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', minBashVersion: '3.2' } as const;

/** One report on `line`, columns `column`..`endColumn`. */
function reported(messageId: string, line: number, column: number, endColumn: number) {
  return {
    messageId,
    data: { required: 'bash 4.0 or newer', target: 'bash 3.2' },
    line,
    column,
    endLine: line,
    endColumn,
  };
}

const FALLTHROUGH = 'case $x in\n  a) echo a ;&\n  b) echo b ;;\nesac\n';
const RESUME = 'case $x in\n  a) echo a ;;&\n  b) echo b ;;\nesac\n';

describe('sh/compat/no-case-fallthrough', () => {
  runShellRuleTests('compat/no-case-fallthrough', noCaseFallthrough, {
    valid: [
      { name: '(b) bash 4.0, ;&', code: FALLTHROUGH, languageOptions: { minBashVersion: '4.0' } },
      { name: '(b) bash 4.0, ;;&', code: RESUME, languageOptions: { minBashVersion: '4.0' } },
      { name: '(b) minBashVersion unset', code: FALLTHROUGH },
      {
        name: '(c) the suggested rewrite',
        code: 'case $x in a) r=a ;; esac\ncase $x in b) r=b ;; a) r=c ;; esac\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'a last branch with no terminator',
        code: 'case $x in a) :\nesac\n',
        languageOptions: BASH_3_2,
      },
      {
        name: ';& in quotes',
        code: "case $x in a) echo ';&' ;; esac\n",
        languageOptions: BASH_3_2,
      },
      {
        name: 'an & inside a pattern',
        code: 'case $x in a\\&b) : ;; esac\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'a background job in a branch',
        code: 'case $x in a) sleep 1 & ;; esac\n',
        languageOptions: BASH_3_2,
      },
    ],
    invalid: [
      {
        name: '(a) ;& at bash 3.2',
        code: FALLTHROUGH,
        languageOptions: BASH_3_2,
        errors: [reported('fallthrough', 2, 13, 15)],
      },
      {
        name: '(a) ;;& at bash 3.2',
        code: RESUME,
        languageOptions: BASH_3_2,
        errors: [reported('resume', 2, 13, 16)],
      },
      {
        name: '(a) both in one statement',
        code: 'case $x in a) : ;& b) : ;;& c) : ;; esac\n',
        languageOptions: BASH_3_2,
        errors: [reported('fallthrough', 1, 17, 19), reported('resume', 1, 25, 28)],
      },
      {
        name: '(a) multibyte text before the terminator keeps the column in UTF-16 units',
        code: 'case $x in 日本) echo "🎉" ;& é) : ;; esac\n',
        languageOptions: BASH_3_2,
        errors: [reported('fallthrough', 1, 26, 28)],
      },
    ],
  });
});
