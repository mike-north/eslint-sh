/**
 * `sh/compat/no-negative-array-index` fixtures in the compat discipline of
 * design/RULES.md: (a) a literal negative subscript under a target that lacks
 * it (Bash 4.3, per Bash NEWS) reports, (b) under one that has it is clean,
 * (c) the suggested alternative (counting from `${#arr[@]}`) is clean.
 * Expected values, including suggestion outputs, are written by hand.
 */
import { describe } from 'vitest';
import { noNegativeArrayIndex } from '../../src/rules/compat/no-negative-array-index.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', minBashVersion: '3.2' } as const;

/** One report on `line`, columns `column`..`endColumn`, with optional suggestions. */
function reported(
  target: string,
  line: number,
  column: number,
  endColumn: number,
  suggestions: readonly { name: string; n: string; output: string }[] = [],
) {
  return {
    messageId: 'negativeIndex',
    data: { required: 'bash 4.3 or newer', target },
    line,
    column,
    endLine: line,
    endColumn,
    suggestions: suggestions.map(({ name, n, output }) => ({
      messageId: 'useArrayLength',
      data: { name, n },
      output,
    })),
  };
}

describe('sh/compat/no-negative-array-index', () => {
  runShellRuleTests('compat/no-negative-array-index', noNegativeArrayIndex, {
    valid: [
      {
        name: '(b) bash 4.3',
        code: 'echo "${arr[-1]}"\n',
        languageOptions: { minBashVersion: '4.3' },
      },
      { name: '(b) bash 5.2', code: 'arr[-1]=x\n', languageOptions: { minBashVersion: '5.2' } },
      { name: '(b) minBashVersion unset', code: 'echo "${arr[-1]}"\n' },
      {
        name: '(c) length-based index',
        code: 'echo "${arr[$((${#arr[@]}-1))]}"\n',
        languageOptions: BASH_3_2,
      },
      { name: 'non-negative index', code: 'echo "${arr[1]}"\n', languageOptions: BASH_3_2 },
      { name: 'arithmetic subtraction', code: 'echo "${arr[n-1]}"\n', languageOptions: BASH_3_2 },
      {
        name: 'substring offset is not a subscript',
        code: 'echo "${v: -1}"\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'a computed negative is not a literal',
        code: 'echo "${arr[-$n]}"\n',
        languageOptions: BASH_3_2,
      },
    ],
    invalid: [
      {
        name: '(a) read at bash 3.2, with the length-based suggestion',
        code: 'echo "${arr[-1]}"\n',
        languageOptions: BASH_3_2,
        errors: [
          reported('bash 3.2', 1, 7, 17, [
            { name: 'arr', n: '1', output: 'echo "${arr[$((${#arr[@]}-1))]}"\n' },
          ]),
        ],
      },
      {
        name: '(a) -2 at bash 4.2',
        code: 'x=${list[-2]}\n',
        languageOptions: { minBashVersion: '4.2' },
        errors: [
          reported('bash 4.2', 1, 3, 14, [
            { name: 'list', n: '2', output: 'x=${list[$((${#list[@]}-2))]}\n' },
          ]),
        ],
      },
      {
        name: '(a) length expansion has no suggestion',
        code: 'echo "${#arr[-1]}"\n',
        languageOptions: BASH_3_2,
        errors: [reported('bash 3.2', 1, 7, 18)],
      },
      {
        name: '(a) assignment has no suggestion',
        code: 'arr[-1]=x\n',
        languageOptions: BASH_3_2,
        errors: [reported('bash 3.2', 1, 1, 10)],
      },
      {
        name: '(a) unquoted unset of an element',
        code: 'unset a[-1]\n',
        languageOptions: BASH_3_2,
        errors: [reported('bash 3.2', 1, 7, 12)],
      },
      {
        name: '(a) quoted unset of an element',
        code: 'unset "a[-2]"\n',
        languageOptions: BASH_3_2,
        errors: [reported('bash 3.2', 1, 7, 14)],
      },
      {
        name: '(a) unset -v after options, through builtin',
        code: 'builtin unset -v a[-1] b\n',
        languageOptions: BASH_3_2,
        errors: [reported('bash 3.2', 1, 18, 23)],
      },
      {
        name: '(a) unset operand after --',
        code: 'unset -- a[-1]\n',
        languageOptions: BASH_3_2,
        errors: [reported('bash 3.2', 1, 10, 15)],
      },
      {
        name: '(a) -01 is negative one',
        code: 'echo "${a[-01]}"\n',
        languageOptions: BASH_3_2,
        errors: [
          reported('bash 3.2', 1, 7, 16, [
            { name: 'a', n: '01', output: 'echo "${a[$((${#a[@]}-01))]}"\n' },
          ]),
        ],
      },
      {
        name: '(a) multibyte text around the read is preserved by the suggestion',
        code: 'echo "🎉 日本 é ${arr[-1]} 🎉"\n',
        languageOptions: BASH_3_2,
        errors: [
          reported('bash 3.2', 1, 16, 26, [
            {
              name: 'arr',
              n: '1',
              output: 'echo "🎉 日本 é ${arr[$((${#arr[@]}-1))]} 🎉"\n',
            },
          ]),
        ],
      },
    ],
  });
});
