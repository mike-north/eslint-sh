/**
 * How `sh/compat/no-lastpipe-semantics` reads `shopt`'s option words: they
 * run up to the first operand (a word that does not start with `-`) or up to
 * `--`, after which every word is an operand. Only an `-s` among those
 * options enables; a `-u` anywhere among them disables, and an option list
 * without `-s` (such as the query `-q`) does not turn `lastpipe` on. The
 * command is also found behind a chain of wrappers.
 *
 * Every expected value is written by hand; the report is the `lastpipe`
 * operand.
 *
 * @see design/RULES.md — Version-compat packs (`compat/*`)
 * @see ../../docs/rules/compat/no-lastpipe-semantics.md — "Rule details"
 * @see https://www.gnu.org/software/bash/manual/bash.html#The-Shopt-Builtin
 */
import { describe } from 'vitest';
import { noLastpipeSemantics } from '../../src/rules/compat/no-lastpipe-semantics.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', minBashVersion: '3.2' } as const;

/** One report against Bash 3.2 on line 1, columns `column`..`endColumn`. */
function reported(column: number, endColumn: number) {
  return {
    messageId: 'lastpipe',
    data: { required: 'bash 4.2 or newer', target: 'bash 3.2' },
    line: 1,
    column,
    endLine: 1,
    endColumn,
  };
}

describe('sh/compat/no-lastpipe-semantics: shopt option words', () => {
  runShellRuleTests('compat/no-lastpipe-semantics', noLastpipeSemantics, {
    valid: [
      {
        name: 'an -s with no operand names no option',
        code: 'shopt -s\n',
        languageOptions: BASH_3_2,
      },
      { name: '-q alone only queries', code: 'shopt -q lastpipe\n', languageOptions: BASH_3_2 },
      {
        name: 'a separate -u beside -s turns the option off',
        code: 'shopt -s -u lastpipe\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'a -u clustered with -s turns the option off',
        code: 'shopt -su lastpipe\n',
        languageOptions: BASH_3_2,
      },
    ],
    invalid: [
      {
        name: 'an operand containing a dash ends the options; later operands still count',
        code: 'shopt -s no-such lastpipe\n',
        languageOptions: BASH_3_2,
        errors: [reported(18, 26)],
      },
      {
        name: 'a -u after -- is an operand, not an option',
        code: 'shopt -s -- -u lastpipe\n',
        languageOptions: BASH_3_2,
        errors: [reported(16, 24)],
      },
      {
        name: 'through two wrappers, the options start after shopt',
        code: 'command builtin shopt -s lastpipe\n',
        languageOptions: BASH_3_2,
        errors: [reported(26, 34)],
      },
    ],
  });
});
