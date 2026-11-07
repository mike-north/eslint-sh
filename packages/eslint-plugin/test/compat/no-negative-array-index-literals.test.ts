/**
 * Which subscripts `sh/compat/no-negative-array-index` treats as a literal
 * negative index: only a unary minus applied to a static integer
 * other than zero (radix spellings have their own suite). A unary plus, a parenthesized operand, a variable, and
 * `-0` are not negative literals. For `unset`, every operand after the
 * command is read, and only an element name with a nonzero negative
 * subscript reports; the same text as an argument to another command does
 * not.
 *
 * Every expected value is written by hand; the report is the subscripted
 * expansion or the `unset` operand.
 *
 * @see design/RULES.md — Version-compat packs (`compat/*`)
 * @see ../../docs/rules/compat/no-negative-array-index.md — "Rule details"
 * @see https://tiswww.case.edu/php/chet/bash/NEWS — Bash 4.3, negative subscripts
 */
import { describe } from 'vitest';
import { noNegativeArrayIndex } from '../../src/rules/compat/no-negative-array-index.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', minBashVersion: '3.2' } as const;

describe('sh/compat/no-negative-array-index: what counts as a negative literal', () => {
  runShellRuleTests('compat/no-negative-array-index', noNegativeArrayIndex, {
    valid: [
      {
        name: 'a unary plus is not negative',
        code: 'echo "${arr[+1]}"\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'a parenthesized operand is not a literal',
        code: 'echo "${arr[-(1)]}"\n',
        languageOptions: BASH_3_2,
      },
      { name: '-0 is zero', code: 'echo "${arr[-0]}"\n', languageOptions: BASH_3_2 },
      {
        name: 'a variable whose name ends in a digit is not a literal',
        code: 'echo "${arr[-x1]}"\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'an element name as an argument to a command other than unset',
        code: "echo 'arr[-1]'\n",
        languageOptions: BASH_3_2,
      },
      {
        name: 'unset of element -0, and of a variable whose name has a digit',
        code: "unset 'arr[-0]' v1\n",
        languageOptions: BASH_3_2,
      },
    ],
    invalid: [
      {
        name: 'unset reads its first operand even when more follow',
        code: "unset 'arr[-1]' other\n",
        languageOptions: BASH_3_2,
        errors: [
          {
            messageId: 'negativeIndex',
            data: { required: 'bash 4.3 or newer', target: 'bash 3.2' },
            line: 1,
            column: 7,
            endLine: 1,
            endColumn: 16,
            suggestions: [],
          },
        ],
      },
    ],
  });
});
