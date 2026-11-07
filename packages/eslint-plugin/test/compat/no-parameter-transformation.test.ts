/**
 * `sh/compat/no-parameter-transformation` fixtures in the compat discipline
 * of design/RULES.md: (a) `${v@op}` under a target that lacks the operator
 * reports, (b) the same under a target that has it is clean, (c) the
 * suggested alternatives and look-alikes (quoted text, an `@` inside a
 * default) are clean. Expected values are written by hand. The gate depends
 * on the operator: `Q E P A a` need Bash 4.4, `U u L K` Bash 5.1, `k` Bash
 * 5.2 (Bash NEWS; proven by the `param-transform-*` probes).
 */
import { describe } from 'vitest';
import { noParameterTransformation } from '../../src/rules/compat/no-parameter-transformation.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', minBashVersion: '3.2' } as const;

/** One report with an alternative, on line 1, columns `column`..`endColumn`. */
function withAlternative(
  operator: string,
  required: string,
  target: string,
  alternative: string,
  column: number,
  endColumn: number,
) {
  return {
    messageId: 'transformation',
    data: { operator, required, target, alternative },
    line: 1,
    column,
    endLine: 1,
    endColumn,
  };
}

/** One report with no alternative, on line 1, columns `column`..`endColumn`. */
function withoutAlternative(
  operator: string,
  required: string,
  target: string,
  column: number,
  endColumn: number,
) {
  return {
    messageId: 'transformationNoAlternative',
    data: { operator, required, target },
    line: 1,
    column,
    endLine: 1,
    endColumn,
  };
}

const PRINTF_Q =
  '`printf \'%q\' "$v"` (it quotes differently, but `eval` reads it back as the same value)';

describe('sh/compat/no-parameter-transformation', () => {
  runShellRuleTests('compat/no-parameter-transformation', noParameterTransformation, {
    valid: [
      {
        name: '(b) bash 5.2 has every operator',
        code: 'echo "${v@Q}" "${v@U}" "${a[@]@k}"\n',
        languageOptions: { minBashVersion: '5.2' },
      },
      {
        name: '(b) bash 4.4 has @Q',
        code: 'echo "${v@Q}"\n',
        languageOptions: { minBashVersion: '4.4' },
      },
      {
        name: '(b) bash 5.1 has @U and @K',
        code: 'echo "${v@U}" "${a[@]@K}"\n',
        languageOptions: { minBashVersion: '5.1' },
      },
      { name: '(b) minBashVersion unset', code: 'echo "${v@Q}"\n' },
      {
        name: '(c) the suggested printf %q',
        code: 'printf \'%q\' "$v"\n',
        languageOptions: BASH_3_2,
      },
      { name: 'a plain expansion', code: 'echo "${v}"\n', languageOptions: BASH_3_2 },
      { name: '@Q as a default value', code: 'echo "${v:-@Q}"\n', languageOptions: BASH_3_2 },
      { name: 'in single quotes', code: "echo '${v@Q}'\n", languageOptions: BASH_3_2 },
      { name: 'the positional parameters', code: 'echo "$@"\n', languageOptions: BASH_3_2 },
    ],
    invalid: [
      {
        name: '(a) @Q at bash 3.2 suggests printf %q',
        code: 'echo "${v@Q}"\n',
        languageOptions: BASH_3_2,
        errors: [withAlternative('Q', 'bash 4.4 or newer', 'bash 3.2', PRINTF_Q, 7, 13)],
      },
      {
        name: '(a) @E suggests printf %b',
        code: 'echo "${e@E}"\n',
        languageOptions: { minBashVersion: '4.3' },
        errors: [
          withAlternative('E', 'bash 4.4 or newer', 'bash 4.3', '`printf \'%b\' "$e"`', 7, 13),
        ],
      },
      {
        name: '(a) @A suggests declare -p',
        code: 'echo "${v@A}"\n',
        languageOptions: BASH_3_2,
        errors: [
          withAlternative(
            'A',
            'bash 4.4 or newer',
            'bash 3.2',
            '`declare -p v` (it prints the declaration; capture it and `eval` it to re-create the variable)',
            7,
            13,
          ),
        ],
      },
      {
        name: '(a) @P and @a have no alternative',
        code: 'echo "${p@P}" "${n@a}"\n',
        languageOptions: BASH_3_2,
        errors: [
          withoutAlternative('P', 'bash 4.4 or newer', 'bash 3.2', 7, 13),
          withoutAlternative('a', 'bash 4.4 or newer', 'bash 3.2', 16, 22),
        ],
      },
      {
        name: '(a) the case operators at bash 3.2 suggest tr',
        code: 'echo "${s@U}" "${s@u}" "${s@L}"\n',
        languageOptions: BASH_3_2,
        errors: [
          withAlternative(
            'U',
            'bash 5.1 or newer',
            'bash 3.2',
            "`tr`, for example $(printf '%s' \"$s\" | tr '[:lower:]' '[:upper:]')",
            7,
            13,
          ),
          withAlternative(
            'u',
            'bash 5.1 or newer',
            'bash 3.2',
            '`tr`, for example $(printf \'%s\' "${s%"${s#?}"}" | tr \'[:lower:]\' \'[:upper:]\')"${s#?}"',
            16,
            22,
          ),
          withAlternative(
            'L',
            'bash 5.1 or newer',
            'bash 3.2',
            "`tr`, for example $(printf '%s' \"$s\" | tr '[:upper:]' '[:lower:]')",
            25,
            31,
          ),
        ],
      },
      {
        name: '(a) the case operators at bash 5.0 suggest the 4.0 case expansions; @Q is fine there',
        code: 'echo "${v@Q}" "${s@U}" "${s@u}" "${s@L}"\n',
        languageOptions: { minBashVersion: '5.0' },
        errors: [
          withAlternative('U', 'bash 5.1 or newer', 'bash 5.0', '`"${s^^}"`', 16, 22),
          withAlternative('u', 'bash 5.1 or newer', 'bash 5.0', '`"${s^}"`', 25, 31),
          withAlternative('L', 'bash 5.1 or newer', 'bash 5.0', '`"${s,,}"`', 34, 40),
        ],
      },
      {
        name: '(a) @K at bash 5.0 and @k at bash 5.1',
        code: 'echo "${a[@]@K}"\n',
        languageOptions: { minBashVersion: '5.0' },
        errors: [withoutAlternative('K', 'bash 5.1 or newer', 'bash 5.0', 7, 16)],
      },
      {
        name: '(a) @k needs bash 5.2',
        code: 'echo "${a[@]@K}" "${a[@]@k}"\n',
        languageOptions: { minBashVersion: '5.1' },
        errors: [withoutAlternative('k', 'bash 5.2 or newer', 'bash 5.1', 19, 28)],
      },
      {
        name: '(a) multibyte text before the expansion keeps the column in UTF-16 units',
        code: 'echo "🎉 日本 ${v@Q} é"\n',
        languageOptions: BASH_3_2,
        errors: [withAlternative('Q', 'bash 4.4 or newer', 'bash 3.2', PRINTF_Q, 13, 19)],
      },
    ],
  });
});
