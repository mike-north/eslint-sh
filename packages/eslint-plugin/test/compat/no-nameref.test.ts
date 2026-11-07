/**
 * `sh/compat/no-nameref` fixtures in the compat discipline of design/RULES.md:
 * (a) `-n` on `declare` / `typeset` / `local` under a target that lacks it
 * reports, (b) the same under a target that has it is clean, (c) the
 * suggested `printf -v` / `${!name}` and every unrelated `-n` are clean.
 * Expected values are written by hand: the report is the option word, and
 * the gate is Bash 4.3 (Bash NEWS for 4.3; proven by the `nameref` and
 * `nameref-declare` probes).
 */
import { describe } from 'vitest';
import { noNameref } from '../../src/rules/compat/no-nameref.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', minBashVersion: '3.2' } as const;

/** One report on line 1, columns `column`..`endColumn`. */
function reported(
  command: string,
  column: number,
  endColumn: number,
  target = 'bash 3.2',
  messageId = 'nameref',
) {
  return {
    messageId,
    data: { command, required: 'bash 4.3 or newer', target },
    line: 1,
    column,
    endLine: 1,
    endColumn,
  };
}

describe('sh/compat/no-nameref', () => {
  runShellRuleTests('compat/no-nameref', noNameref, {
    valid: [
      {
        name: '(b) bash 4.3',
        code: 'f() { local -n ref=$1; }\n',
        languageOptions: { minBashVersion: '4.3' },
      },
      { name: '(b) minBashVersion unset', code: 'declare -n ref=x\n' },
      {
        name: '(c) the suggested printf -v and indirect read',
        code: 'f() { printf -v "$1" \'%s\' value; }\ng() { echo "${!1}"; }\n',
        languageOptions: BASH_3_2,
      },
      { name: 'a local named n', code: 'f() { local n=1; }\n', languageOptions: BASH_3_2 },
      { name: 'another declare option', code: 'declare -i n\n', languageOptions: BASH_3_2 },
      {
        name: '-n of echo and read',
        code: 'echo -n x\nread -n 1 key\n',
        languageOptions: BASH_3_2,
      },
      { name: 'after --', code: 'declare -- -n\n', languageOptions: BASH_3_2 },
      { name: 'after an operand', code: 'declare x -n\n', languageOptions: BASH_3_2 },
      { name: 'export is out of scope', code: 'export -n x\n', languageOptions: BASH_3_2 },
      { name: 'in quotes', code: "echo 'local -n ref'\n", languageOptions: BASH_3_2 },
    ],
    invalid: [
      {
        name: '(a) local -n at bash 3.2',
        code: 'f() { local -n ref=$1; }\n',
        languageOptions: BASH_3_2,
        errors: [reported('local', 13, 15)],
      },
      {
        name: '(a) declare -n at bash 4.2',
        code: 'declare -n r=target\n',
        languageOptions: { minBashVersion: '4.2' },
        errors: [reported('declare', 9, 11, 'bash 4.2')],
      },
      {
        name: '(a) inside a typeset cluster',
        code: 'typeset -rn r\n',
        languageOptions: BASH_3_2,
        errors: [reported('typeset', 9, 12)],
      },
      {
        name: '(a) through the builtin wrapper',
        code: 'builtin declare -n r\n',
        languageOptions: BASH_3_2,
        errors: [reported('declare', 17, 19)],
      },
      {
        name: '(a) posix gets the eval advice',
        code: 'declare -n r\n',
        languageOptions: { dialect: 'posix' },
        errors: [reported('declare', 9, 11, 'POSIX sh', 'namerefPosix')],
      },
      {
        name: '(a) multibyte text before the declaration keeps the column in UTF-16 units',
        code: 'echo "🎉 日本"; local -n ref=é\n',
        languageOptions: BASH_3_2,
        errors: [reported('local', 21, 23)],
      },
    ],
  });
});
