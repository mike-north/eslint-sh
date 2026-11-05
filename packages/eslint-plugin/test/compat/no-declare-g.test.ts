/**
 * `sh/compat/no-declare-g` fixtures in the compat discipline of
 * design/RULES.md: (a) `-g` under a target that lacks it reports, (b) the same
 * under a target that has it is clean, (c) the suggested alternative (a plain
 * assignment) is clean. Expected values are written by hand: the report is the
 * `-g` option word, and the gate is Bash 4.2 (Bash NEWS for 4.2).
 */
import { describe } from 'vitest';
import { noDeclareG } from '../../src/rules/compat/no-declare-g.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', shellVersion: '3.2' } as const;

/** One report on `line`, columns `column`..`endColumn`. */
function reported(
  command: string,
  target: string,
  line: number,
  column: number,
  endColumn: number,
) {
  return {
    messageId: 'declareGlobal',
    data: { command, required: 'bash 4.2 or newer', target },
    line,
    column,
    endLine: line,
    endColumn,
  };
}

describe('sh/compat/no-declare-g', () => {
  runShellRuleTests('compat/no-declare-g', noDeclareG, {
    valid: [
      {
        name: '(b) bash 4.2',
        code: 'f() { declare -g x=1; }\n',
        languageOptions: { shellVersion: '4.2' },
      },
      {
        name: '(b) bash 5.2',
        code: 'f() { typeset -g x=1; }\n',
        languageOptions: { shellVersion: '5.2' },
      },
      { name: '(b) shellVersion unset', code: 'f() { declare -g x=1; }\n' },
      {
        name: '(b) bash 4.1 is older, but 4.10 is not',
        code: 'declare -g x\n',
        languageOptions: { shellVersion: '4.10' },
      },
      { name: '(c) plain assignment', code: 'f() { x=1; }\n', languageOptions: BASH_3_2 },
      { name: '(c) export assignment', code: 'f() { export x=1; }\n', languageOptions: BASH_3_2 },
      { name: 'other options', code: 'declare -r -x x=1\n', languageOptions: BASH_3_2 },
      {
        name: 'a name after the operands is not an option',
        code: 'declare x -g\n',
        languageOptions: BASH_3_2,
      },
      { name: 'options end at --', code: 'declare -- -g\n', languageOptions: BASH_3_2 },
      { name: 'local is out of scope', code: 'f() { local -g x; }\n', languageOptions: BASH_3_2 },
      { name: 'an -g argument to another command', code: 'grep -g x\n', languageOptions: BASH_3_2 },
    ],
    invalid: [
      {
        name: '(a) declare -g at bash 3.2',
        code: 'f() { declare -g x=1; }\n',
        languageOptions: BASH_3_2,
        errors: [reported('declare', 'bash 3.2', 1, 15, 17)],
      },
      {
        name: '(a) typeset -g at bash 4.1',
        code: 'typeset -g x\n',
        languageOptions: { shellVersion: '4.1' },
        errors: [reported('typeset', 'bash 4.1', 1, 9, 11)],
      },
      {
        name: '#195 criterion 4: -Ag cannot be written as a plain assignment',
        code: 'declare -Ag LOG_START_TIMES\n',
        languageOptions: BASH_3_2,
        errors: [
          {
            messageId: 'declareGlobalWithAttributes',
            data: {
              command: 'declare',
              flags: '-Ag',
              required: 'bash 4.2 or newer',
              target: 'bash 3.2',
            },
            line: 1,
            column: 9,
            endLine: 1,
            endColumn: 12,
          },
        ],
      },
      {
        name: '#195 criterion 4: -gi keeps no name=value advice either',
        code: 'f() { typeset -gi n=1; }\n',
        languageOptions: BASH_3_2,
        errors: [
          {
            messageId: 'declareGlobalWithAttributes',
            data: {
              command: 'typeset',
              flags: '-gi',
              required: 'bash 4.2 or newer',
              target: 'bash 3.2',
            },
            line: 1,
            column: 15,
            endLine: 1,
            endColumn: 18,
          },
        ],
      },
      {
        name: '#195 criterion 4: -g -A as separate words',
        code: 'declare -g -A m\n',
        languageOptions: BASH_3_2,
        errors: [
          {
            messageId: 'declareGlobalWithAttributes',
            data: {
              command: 'declare',
              flags: '-g -A',
              required: 'bash 4.2 or newer',
              target: 'bash 3.2',
            },
            line: 1,
            column: 9,
            endLine: 1,
            endColumn: 11,
          },
        ],
      },
      {
        name: '#195 criterion 4: -g -i as separate words',
        code: 'declare -g -i n=1\n',
        languageOptions: BASH_3_2,
        errors: [
          {
            messageId: 'declareGlobalWithAttributes',
            data: {
              command: 'declare',
              flags: '-g -i',
              required: 'bash 4.2 or newer',
              target: 'bash 3.2',
            },
            line: 1,
            column: 9,
            endLine: 1,
            endColumn: 11,
          },
        ],
      },
      {
        name: '#195 criterion 4: typeset -g -r',
        code: 'typeset -g -r c\n',
        languageOptions: BASH_3_2,
        errors: [
          {
            messageId: 'declareGlobalWithAttributes',
            data: {
              command: 'typeset',
              flags: '-g -r',
              required: 'bash 4.2 or newer',
              target: 'bash 3.2',
            },
            line: 1,
            column: 9,
            endLine: 1,
            endColumn: 11,
          },
        ],
      },
      {
        name: '#195 criterion 4: -A before -g',
        code: 'declare -A -g m\n',
        languageOptions: BASH_3_2,
        errors: [
          {
            messageId: 'declareGlobalWithAttributes',
            data: {
              command: 'declare',
              flags: '-A -g',
              required: 'bash 4.2 or newer',
              target: 'bash 3.2',
            },
            line: 1,
            column: 12,
            endLine: 1,
            endColumn: 14,
          },
        ],
      },
      {
        name: '#195 criterion 4: a joined cluster plus a separate word',
        code: 'declare -gx -A m\n',
        languageOptions: BASH_3_2,
        errors: [
          {
            messageId: 'declareGlobalWithAttributes',
            data: {
              command: 'declare',
              flags: '-gx -A',
              required: 'bash 4.2 or newer',
              target: 'bash 3.2',
            },
            line: 1,
            column: 9,
            endLine: 1,
            endColumn: 12,
          },
        ],
      },
      {
        name: '#195 criterion 4: -g -x as separate words keeps the plain-assignment message',
        code: 'f() { declare -g -x x=1; }\n',
        languageOptions: BASH_3_2,
        errors: [reported('declare', 'bash 3.2', 1, 15, 17)],
      },
      {
        name: '(a) -g inside a cluster',
        code: 'declare -gx x=1\n',
        languageOptions: BASH_3_2,
        errors: [reported('declare', 'bash 3.2', 1, 9, 12)],
      },
      {
        name: '(a) posix, any version',
        code: 'declare -g x\n',
        languageOptions: { dialect: 'posix', shellVersion: '5.2' },
        errors: [reported('declare', 'POSIX sh', 1, 9, 11)],
      },
      {
        name: '(a) through the builtin wrapper',
        code: 'builtin declare -g x\n',
        languageOptions: BASH_3_2,
        errors: [reported('declare', 'bash 3.2', 1, 17, 19)],
      },
      {
        name: '(a) multibyte text before the declaration keeps the column in UTF-16 units',
        code: 'echo "🎉 日本 é"; declare -g x\n',
        languageOptions: BASH_3_2,
        errors: [reported('declare', 'bash 3.2', 1, 26, 28)],
      },
    ],
  });
});
