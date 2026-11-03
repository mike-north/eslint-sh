/**
 * `sh/compat/no-associative-arrays` fixtures (issue #151 criteria 3 and 5),
 * in the compat fixture discipline of design/RULES.md: (a) the feature under
 * a target that lacks it reports, (b) the same feature under a target that
 * has it is clean, (c) the suggested alternative (a `jq` lookup) is clean.
 *
 * Every expected value is written by hand: the reported node is the `-A`
 * option word, and the message data names the command, Bash 4.0, and the
 * configured target.
 *
 * @see design/RULES.md — Version-compat packs (`compat/*`)
 */
import { describe, expect, it } from 'vitest';
import { noAssociativeArrays } from '../../src/rules/compat/no-associative-arrays.js';
import { runShellRuleTests } from '../rule-tester.js';
import { verifyShell } from '../helpers.js';

const BASH_3_2 = { dialect: 'bash', shellVersion: '3.2' } as const;
const POSIX = { dialect: 'posix' } as const;

/** One report at `line:column`..`endColumn` for `command`, against `target`. */
function reported(
  command: string,
  target: string,
  line: number,
  column: number,
  endColumn: number,
) {
  return {
    messageId: 'associativeArray',
    data: { command, required: 'bash 4.0 or newer', target },
    line,
    column,
    endLine: line,
    endColumn,
  };
}

/** The portable alternative the message recommends, as a whole script. */
const JQ_LOOKUP = 'value=$(jq -r --arg k "$key" \'.[$k]\' map.json)\necho "$value"\n';

describe('sh/compat/no-associative-arrays', () => {
  runShellRuleTests('compat/no-associative-arrays', noAssociativeArrays, {
    valid: [
      // (b) legal version → clean.
      {
        name: '(b) declare -A at bash 4.0',
        code: 'declare -A map\n',
        languageOptions: { shellVersion: '4.0' },
      },
      {
        name: '(b) declare -A at bash 5.2',
        code: 'declare -A map\n',
        languageOptions: { shellVersion: '5.2' },
      },
      {
        name: '(b) typeset -A at bash 4',
        code: 'typeset -A map\n',
        languageOptions: { shellVersion: '4' },
      },
      { name: '(b) shellVersion unset means the newest bash', code: 'declare -A map\n' },
      {
        name: '(b) mksh has no gate data, so no report',
        code: 'typeset -A map\n',
        languageOptions: { dialect: 'mksh', shellVersion: '3.2' },
      },
      // (c) the suggested alternative → clean.
      { name: '(c) jq keyed lookup at bash 3.2', code: JQ_LOOKUP, languageOptions: BASH_3_2 },
      { name: '(c) jq keyed lookup under posix', code: JQ_LOOKUP, languageOptions: POSIX },
      // Declarations that are not associative arrays.
      { name: 'indexed array', code: 'declare -a list\n', languageOptions: BASH_3_2 },
      { name: 'other options', code: 'declare -r -x name=1\n', languageOptions: BASH_3_2 },
      {
        name: 'a name after the operands is not an option',
        code: 'declare m -A\n',
        languageOptions: BASH_3_2,
      },
      { name: 'options end at --', code: 'declare -- -A\n', languageOptions: BASH_3_2 },
      {
        name: 'options end at a word that is not static',
        code: 'declare "$flag" -A\n',
        languageOptions: BASH_3_2,
      },
      { name: '+A is not a declaration', code: 'declare +A m\n', languageOptions: BASH_3_2 },
      {
        name: 'local -A is out of scope',
        code: 'f() { local -A m; }\n',
        languageOptions: BASH_3_2,
      },
      { name: 'an -A argument to another command', code: 'ls -A\n', languageOptions: BASH_3_2 },
    ],
    invalid: [
      // (a) illegal version → report.
      {
        name: '(a) declare -A at bash 3.2',
        code: 'declare -A map\n',
        languageOptions: BASH_3_2,
        errors: [reported('declare', 'bash 3.2', 1, 9, 11)],
      },
      {
        name: '(a) typeset -A at bash 3.2',
        code: 'typeset -A map\n',
        languageOptions: BASH_3_2,
        errors: [reported('typeset', 'bash 3.2', 1, 9, 11)],
      },
      {
        name: '(a) -A inside an option cluster, with an initializer',
        code: 'declare -gA map=([k]=v)\n',
        languageOptions: { shellVersion: '3' },
        errors: [reported('declare', 'bash 3', 1, 9, 12)],
      },
      {
        name: '(a) -A after another option',
        code: 'declare -r -A map\n',
        languageOptions: BASH_3_2,
        errors: [reported('declare', 'bash 3.2', 1, 12, 14)],
      },
      {
        name: '(a) 3.10 is still older than 4.0',
        code: 'declare -A map\n',
        languageOptions: { shellVersion: '3.10' },
        errors: [reported('declare', 'bash 3.10', 1, 9, 11)],
      },
      {
        name: '(a) inside a function body',
        code: 'f() {\n  declare -A map\n}\n',
        languageOptions: BASH_3_2,
        errors: [reported('declare', 'bash 3.2', 2, 11, 13)],
      },
      {
        name: '(a) bats files are gated as bash',
        code: 'declare -A map\n',
        languageOptions: { dialect: 'bats', shellVersion: '3.2' },
        errors: [reported('declare', 'bash 3.2', 1, 9, 11)],
      },
      {
        name: '(a) posix parses declare as a command; reported at any version',
        code: 'declare -A map\n',
        languageOptions: { dialect: 'posix', shellVersion: '5.2' },
        errors: [reported('declare', 'POSIX sh', 1, 9, 11)],
      },
      {
        name: '(a) through the builtin wrapper',
        code: 'builtin typeset -A map\n',
        languageOptions: BASH_3_2,
        errors: [reported('typeset', 'bash 3.2', 1, 17, 19)],
      },
      {
        name: '(a) through the command wrapper under posix',
        code: 'command declare -A map\n',
        languageOptions: POSIX,
        errors: [reported('declare', 'POSIX sh', 1, 17, 19)],
      },
      {
        name: '(a) multibyte text before the declaration keeps the column in UTF-16 units',
        // Emoji (2 UTF-16 units), CJK, and a combining mark (`e` + U+0301).
        code: 'echo "🎉 日本 e\u0301"; declare -A map\n',
        languageOptions: BASH_3_2,
        errors: [reported('declare', 'bash 3.2', 1, 26, 28)],
      },
    ],
  });
});

describe('sh/compat/no-associative-arrays message', () => {
  it('points at jq for the keyed lookup', () => {
    const messages = verifyShell('declare -A map\n', {
      languageOptions: BASH_3_2,
      rules: { 'sh/compat/no-associative-arrays': 'error' },
    });
    expect(messages.map(({ message }) => message)).toEqual([
      'Associative arrays (`declare -A`) need bash 4.0 or newer, but this file targets bash 3.2. Consider moving the keyed lookup into `jq`, for example `jq -r --arg k "$key" \'.[$k]\' map.json`.',
    ]);
  });
});
