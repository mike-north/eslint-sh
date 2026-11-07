/**
 * `sh/compat/no-case-modification` fixtures in the compat discipline of
 * design/RULES.md: (a) a case-modifying expansion under a target that lacks it
 * (Bash 4.0, per Bash NEWS) reports with its `tr` alternative, (b) under one
 * that has it is clean, (c) the `tr` alternative is clean. Expected values,
 * including the example in each message, are written by hand.
 */
import { describe } from 'vitest';
import { noCaseModification } from '../../src/rules/compat/no-case-modification.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', minBashVersion: '3.2' } as const;

/** One report on `line`, columns `column`..`endColumn`. */
function reported(
  operator: string,
  example: string,
  target: string,
  line: number,
  column: number,
  endColumn: number,
) {
  return {
    messageId: 'caseModification',
    data: { required: 'bash 4.0 or newer', target, operator, example },
    line,
    column,
    endLine: line,
    endColumn,
  };
}

const LOWER = "$(printf '%s' \"$v\" | tr '[:upper:]' '[:lower:]')";
const UPPER = "$(printf '%s' \"$v\" | tr '[:lower:]' '[:upper:]')";

describe('sh/compat/no-case-modification', () => {
  runShellRuleTests('compat/no-case-modification', noCaseModification, {
    valid: [
      { name: '(b) bash 4.0', code: 'x=${v,,}\n', languageOptions: { minBashVersion: '4.0' } },
      { name: '(b) bash 5.2', code: 'x=${v^^}\n', languageOptions: { minBashVersion: '5.2' } },
      { name: '(b) minBashVersion unset', code: 'x=${v^}\n' },
      {
        name: '(c) tr alternative',
        code: "x=$(printf '%s' \"$v\" | tr '[:upper:]' '[:lower:]')\n",
        languageOptions: BASH_3_2,
      },
      { name: 'default-value expansion', code: 'x=${v:-,,}\n', languageOptions: BASH_3_2 },
      { name: 'suffix removal', code: 'x=${v%,}\n', languageOptions: BASH_3_2 },
      { name: 'plain expansion', code: 'x=$v\n', languageOptions: BASH_3_2 },
    ],
    invalid: [
      {
        name: '(a) ${v,,} at bash 3.2',
        code: 'x=${v,,}\n',
        languageOptions: BASH_3_2,
        errors: [reported(',,', LOWER, 'bash 3.2', 1, 3, 9)],
      },
      {
        name: '(a) ${v^^} at bash 3.2',
        code: 'x=${v^^}\n',
        languageOptions: BASH_3_2,
        errors: [reported('^^', UPPER, 'bash 3.2', 1, 3, 9)],
      },
      {
        name: '(a) ${v^} converts the first character only',
        code: 'echo "${v^}"\n',
        languageOptions: BASH_3_2,
        errors: [
          reported(
            '^',
            '$(printf \'%s\' "${v%"${v#?}"}" | tr \'[:lower:]\' \'[:upper:]\')"${v#?}"',
            'bash 3.2',
            1,
            7,
            12,
          ),
        ],
      },
      {
        name: '(a) ${v,} converts the first character only',
        code: 'echo ${v,}\n',
        languageOptions: BASH_3_2,
        errors: [
          reported(
            ',',
            '$(printf \'%s\' "${v%"${v#?}"}" | tr \'[:upper:]\' \'[:lower:]\')"${v#?}"',
            'bash 3.2',
            1,
            6,
            11,
          ),
        ],
      },
      {
        name: '(a) a pattern form offers no tr equivalent',
        code: 'w=banana; echo "${w^^a}"\n',
        languageOptions: BASH_3_2,
        errors: [
          {
            messageId: 'caseModificationPattern',
            data: { required: 'bash 4.0 or newer', target: 'bash 3.2', operator: '^^' },
            line: 1,
            column: 17,
            endLine: 1,
            endColumn: 24,
          },
        ],
      },
      {
        name: '(a) a first-character pattern form offers no tr equivalent',
        code: 'echo ${w,[A-Z]}\n',
        languageOptions: BASH_3_2,
        errors: [
          {
            messageId: 'caseModificationPattern',
            data: { required: 'bash 4.0 or newer', target: 'bash 3.2', operator: ',' },
            line: 1,
            column: 6,
            endLine: 1,
            endColumn: 16,
          },
        ],
      },
      {
        name: '(a) the example names the variable',
        code: 'x=${name,,}\n',
        languageOptions: { minBashVersion: '3' },
        errors: [reported(',,', LOWER.replace('"$v"', '"$name"'), 'bash 3', 1, 3, 12)],
      },
      {
        name: '(a) multibyte text before the expansion keeps the column in UTF-16 units',
        code: 'echo "🎉 日本 é" ${v,,}\n',
        languageOptions: BASH_3_2,
        errors: [reported(',,', LOWER, 'bash 3.2', 1, 17, 23)],
      },
    ],
  });
});
