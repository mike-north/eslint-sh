/**
 * `sh/compat/no-case-attributes` fixtures in the compat discipline of
 * design/RULES.md: (a) `-l` / `-u` on `declare` / `typeset` / `local` under a
 * target that lacks them reports, (b) the same under a target that has them
 * is clean, (c) the suggested `tr` conversion and every unrelated `-l` / `-u`
 * are clean. Expected values are written by hand: the report is the option
 * word, and the gate is Bash 4.0 (Bash NEWS for 4.0; proven by the
 * `declare-lu` and `declare-lu-local` probes).
 */
import { describe } from 'vitest';
import { noCaseAttributes } from '../../src/rules/compat/no-case-attributes.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', shellVersion: '3.2' } as const;

const TR_LOWER = "tr '[:upper:]' '[:lower:]'";
const TR_UPPER = "tr '[:lower:]' '[:upper:]'";

/** One report on line 1, columns `column`..`endColumn`. */
function reported(
  command: string,
  flag: 'l' | 'u',
  column: number,
  endColumn: number,
  target = 'bash 3.2',
) {
  return {
    messageId: 'caseAttribute',
    data: {
      command,
      flag,
      tr: flag === 'l' ? TR_LOWER : TR_UPPER,
      required: 'bash 4.0 or newer',
      target,
    },
    line: 1,
    column,
    endLine: 1,
    endColumn,
  };
}

describe('sh/compat/no-case-attributes', () => {
  runShellRuleTests('compat/no-case-attributes', noCaseAttributes, {
    valid: [
      { name: '(b) bash 4.0', code: 'declare -l v\n', languageOptions: { shellVersion: '4.0' } },
      { name: '(b) shellVersion unset', code: 'f() { local -u v; }\n' },
      {
        name: '(c) the suggested tr conversion',
        code: `v=$(printf '%s' "$v" | ${TR_LOWER})\n`,
        languageOptions: BASH_3_2,
      },
      {
        name: 'another declare option',
        code: 'declare -i n\ndeclare -r x=1\n',
        languageOptions: BASH_3_2,
      },
      { name: '-u of read', code: 'read -u 3 line\n', languageOptions: BASH_3_2 },
      { name: '-l of ls', code: 'ls -l\n', languageOptions: BASH_3_2 },
      { name: 'a local named l', code: 'f() { local l=1; }\n', languageOptions: BASH_3_2 },
      { name: 'after --', code: 'declare -- -l\n', languageOptions: BASH_3_2 },
      { name: 'in quotes', code: "echo 'declare -l v'\n", languageOptions: BASH_3_2 },
    ],
    invalid: [
      {
        name: '(a) declare -l at bash 3.2',
        code: 'declare -l lo=HeLLo\n',
        languageOptions: BASH_3_2,
        errors: [reported('declare', 'l', 9, 11)],
      },
      {
        name: '(a) local -u at bash 3.9',
        code: 'f() { local -u up; }\n',
        languageOptions: { shellVersion: '3.9' },
        errors: [reported('local', 'u', 13, 15, 'bash 3.9')],
      },
      {
        name: '(a) inside a typeset cluster',
        code: 'typeset -lx v\n',
        languageOptions: BASH_3_2,
        errors: [reported('typeset', 'l', 9, 12)],
      },
      {
        name: '(a) -l and -u in one cluster cancel out, so no tr conversion is offered',
        code: 'declare -lu v\ntypeset -ul w\n',
        languageOptions: BASH_3_2,
        errors: [
          {
            messageId: 'caseAttributesBoth',
            data: {
              command: 'declare',
              option: '-lu',
              required: 'bash 4.0 or newer',
              target: 'bash 3.2',
            },
            line: 1,
            column: 9,
            endLine: 1,
            endColumn: 12,
          },
          {
            messageId: 'caseAttributesBoth',
            data: {
              command: 'typeset',
              option: '-ul',
              required: 'bash 4.0 or newer',
              target: 'bash 3.2',
            },
            line: 2,
            column: 9,
            endLine: 2,
            endColumn: 12,
          },
        ],
      },
      {
        name: '(a) posix, any version',
        code: 'local -u v\n',
        languageOptions: { dialect: 'posix', shellVersion: '5.2' },
        errors: [reported('local', 'u', 7, 9, 'POSIX sh')],
      },
      {
        name: '(a) multibyte text before the declaration keeps the column in UTF-16 units',
        code: 'echo "🎉 日本"; declare -u v=é\n',
        languageOptions: BASH_3_2,
        errors: [reported('declare', 'u', 23, 25)],
      },
    ],
  });
});
