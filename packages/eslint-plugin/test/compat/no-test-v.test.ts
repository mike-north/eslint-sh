/**
 * `sh/compat/no-test-v` fixtures in the compat discipline of design/RULES.md:
 * (a) the `-v` test under a target that lacks it reports, (b) the same under
 * a target that has it is clean, (c) the suggested alternative
 * (`[ -n "${x+set}" ]`) and every `-v` that `test` does not read as the
 * operator are clean. Expected values are written by hand: the report is the
 * `[[` test or the `-v` word, and the gate is Bash 4.2 (Bash NEWS for 4.2;
 * proven by the `test-v` probe).
 */
import { describe } from 'vitest';
import { noTestV } from '../../src/rules/compat/no-test-v.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', shellVersion: '3.2' } as const;

/** One report on line 1, columns `column`..`endColumn`. */
function reported(name: string, column: number, endColumn: number, target = 'bash 3.2') {
  return {
    messageId: 'testV',
    data: { name, required: 'bash 4.2 or newer', target },
    line: 1,
    column,
    endLine: 1,
    endColumn,
  };
}

describe('sh/compat/no-test-v', () => {
  runShellRuleTests('compat/no-test-v', noTestV, {
    valid: [
      {
        name: '(b) bash 4.2',
        code: '[[ -v x ]]\ntest -v y\n',
        languageOptions: { shellVersion: '4.2' },
      },
      { name: '(b) shellVersion unset', code: '[[ -v x ]]\n' },
      { name: '(c) the suggested test', code: '[ -n "${x+set}" ]\n', languageOptions: BASH_3_2 },
      { name: '-v as the right operand of =', code: '[ "$a" = -v ]\n', languageOptions: BASH_3_2 },
      { name: '-v as the left operand of =', code: '[ -v = "$a" ]\n', languageOptions: BASH_3_2 },
      { name: '-v as the operand of -n', code: '[ -n -v ]\n', languageOptions: BASH_3_2 },
      {
        name: 'a lone -v is a non-empty string',
        code: '[ -v ]\ntest -v\n',
        languageOptions: BASH_3_2,
      },
      { name: '-v in [[ as a string operand', code: '[[ $a == -v ]]\n', languageOptions: BASH_3_2 },
      { name: 'another unary test', code: '[[ -n $v ]]\n[ -e f ]\n', languageOptions: BASH_3_2 },
      { name: '-v of another command', code: 'grep -v x file\n', languageOptions: BASH_3_2 },
      { name: '-v as an echo argument', code: 'echo -v x\n', languageOptions: BASH_3_2 },
      { name: '-v in single quotes', code: "echo '[[ -v x ]]'\n", languageOptions: BASH_3_2 },
      { name: '-v in double quotes', code: 'echo "test -v x"\n', languageOptions: BASH_3_2 },
      {
        name: 'an unquoted expansion before -v may be any number of words',
        code: '[ $u -v s ]\n',
        languageOptions: BASH_3_2,
      },
      { name: '[ without its closing ]', code: '[ -v x\n', languageOptions: BASH_3_2 },
    ],
    invalid: [
      {
        name: '(a) [[ -v x ]] at bash 3.2',
        code: '[[ -v x ]]\n',
        languageOptions: BASH_3_2,
        errors: [reported('x', 4, 8)],
      },
      {
        name: '(a) test -v at bash 4.1',
        code: 'test -v y\n',
        languageOptions: { shellVersion: '4.1' },
        errors: [reported('y', 6, 8, 'bash 4.1')],
      },
      {
        name: '(a) [ -v z ]',
        code: '[ -v z ]\n',
        languageOptions: BASH_3_2,
        errors: [reported('z', 3, 5)],
      },
      {
        name: '(a) [ ! -v q ]',
        code: '[ ! -v q ]\n',
        languageOptions: BASH_3_2,
        errors: [reported('q', 5, 7)],
      },
      {
        name: '(a) [[ ! -v x ]]',
        code: '[[ ! -v x ]]\n',
        languageOptions: BASH_3_2,
        errors: [reported('x', 6, 10)],
      },
      {
        name: '(a) inside a longer expression',
        code: '[ -e f -a -v w ]\n',
        languageOptions: BASH_3_2,
        errors: [reported('w', 11, 13)],
      },
      {
        name: '(a) inside parentheses',
        code: '[ \\( -v p \\) ]\n',
        languageOptions: BASH_3_2,
        errors: [reported('p', 6, 8)],
      },
      {
        name: '(a) a double-quoted name is one operand',
        code: '[ -v "$name" ]\n',
        languageOptions: BASH_3_2,
        errors: [reported('name', 3, 5)],
      },
      {
        name: '(a) through the builtin wrapper',
        code: 'builtin test -v x\n',
        languageOptions: BASH_3_2,
        errors: [reported('x', 14, 16)],
      },
      {
        name: '(a) posix, any version',
        code: '[ -v x ]\n',
        languageOptions: { dialect: 'posix', shellVersion: '5.2' },
        errors: [reported('x', 3, 5, 'POSIX sh')],
      },
      {
        name: '(a) multibyte text before the test keeps the column in UTF-16 units',
        code: 'echo "🎉 日本"; [ -v é ]\n',
        languageOptions: BASH_3_2,
        errors: [reported('name', 17, 19)],
      },
    ],
  });
});
