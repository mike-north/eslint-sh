/**
 * How the `declare` / `typeset` option reader shared by the compat rules
 * decides which words are options, shown through
 * `sh/compat/no-associative-arrays`: option processing stops at the first
 * operand exactly as the builtin's own parser does, whether the command is
 * Bash's declaration clause or an ordinary command (POSIX mode, or behind a
 * chain of wrappers such as `command builtin declare`). An operand is a
 * variable name, with or without an initializer, or any word that does not
 * start with `-` or `+`.
 *
 * Every expected value is written by hand; the reported node is the `-A`
 * option word.
 *
 * @see design/RULES.md — Version-compat packs (`compat/*`)
 * @see ../../docs/rules/compat/no-associative-arrays.md — "Rule details"
 * @see https://www.gnu.org/software/bash/manual/bash.html#Bash-Builtins — `declare`, `builtin`
 */
import { describe } from 'vitest';
import { noAssociativeArrays } from '../../src/rules/compat/no-associative-arrays.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', minBashVersion: '3.2' } as const;
const POSIX = { dialect: 'posix' } as const;

describe('sh/compat/no-associative-arrays: where declaration options end', () => {
  runShellRuleTests('compat/no-associative-arrays', noAssociativeArrays, {
    valid: [
      {
        name: 'a name with an initializer that looks like an option is an operand',
        code: 'declare m=-A\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'behind a wrapper, a name ends the options',
        code: 'builtin declare m -A\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'behind a wrapper, a word with a dash inside it is an operand, not an option',
        code: 'builtin declare m-x -A\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'under posix, a declare whose options lack A is clean',
        code: 'declare -a list\n',
        languageOptions: POSIX,
      },
    ],
    invalid: [
      {
        name: 'through two wrappers, the options start after the declaration command',
        code: 'command builtin declare -A m\n',
        languageOptions: BASH_3_2,
        errors: [
          {
            messageId: 'associativeArray',
            data: { command: 'declare', required: 'bash 4.0 or newer', target: 'bash 3.2' },
            line: 1,
            column: 25,
            endLine: 1,
            endColumn: 27,
          },
        ],
      },
    ],
  });
});
