/**
 * `sh/compat/no-unicode-escape` fixtures in the compat discipline of
 * design/RULES.md: (a) a `\u` / `\U` escape in `$'…'` under a target that
 * does not decode it to UTF-8 reports, (b) the same under a target that does
 * is clean, (c) the suggested octal escapes and look-alikes (other quoting,
 * an escaped backslash, `\c`) are clean. Expected values are written by
 * hand. The gate depends on the code point: Bash 4.2 for most, Bash 4.3 for
 * U+0080 to U+00FF, which the 4.2 release writes as one Latin-1 byte
 * (proven by the `unicode-escape` and `unicode-escape-beyond-latin1`
 * probes).
 *
 * The shell text is built from {@link BS} so that every backslash in it is
 * visible here as written in the script.
 */
import { describe } from 'vitest';
import { noUnicodeEscape } from '../../src/rules/compat/no-unicode-escape.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', minBashVersion: '3.2' } as const;

/** One backslash, as the shell script contains it. */
const BS = '\\';

/** One report on line 1, columns `column`..`endColumn`. */
function reported(
  messageId: 'unicodeEscape' | 'unicodeEscapeLatin1',
  escape: string,
  octal: string,
  required: string,
  target: string,
  column: number,
  endColumn: number,
) {
  return {
    messageId,
    data: { escape, octal, required, target },
    line: 1,
    column,
    endLine: 1,
    endColumn,
  };
}

const E_ACUTE = `${BS}u00e9`;
const E_ACUTE_OCTAL = `${BS}303${BS}251`;
const CHECK = `${BS}u2713`;
const CHECK_OCTAL = `${BS}342${BS}234${BS}223`;
const PARTY = `${BS}U0001F389`;
const PARTY_OCTAL = `${BS}360${BS}237${BS}216${BS}211`;

describe('sh/compat/no-unicode-escape', () => {
  runShellRuleTests('compat/no-unicode-escape', noUnicodeEscape, {
    valid: [
      {
        name: '(b) bash 4.3 decodes every code point',
        code: `echo $'${E_ACUTE}${CHECK}'\n`,
        languageOptions: { minBashVersion: '4.3' },
      },
      {
        name: '(b) bash 4.2 decodes outside U+0080..U+00FF',
        code: `echo $'${CHECK}${PARTY}'\n`,
        languageOptions: { minBashVersion: '4.2' },
      },
      { name: '(b) minBashVersion unset', code: `echo $'${E_ACUTE}'\n` },
      {
        name: '(c) the suggested octal escapes',
        code: `echo $'${E_ACUTE_OCTAL}'\n`,
        languageOptions: BASH_3_2,
      },
      {
        name: 'a single-quoted string does not decode escapes',
        code: `echo '${E_ACUTE}'\n`,
        languageOptions: BASH_3_2,
      },
      {
        name: 'a double-quoted string does not decode escapes',
        code: `echo "${E_ACUTE}"\n`,
        languageOptions: BASH_3_2,
      },
      {
        name: 'an escaped backslash before u',
        code: `echo $'${BS}${E_ACUTE}'\n`,
        languageOptions: BASH_3_2,
      },
      {
        name: 'the u belongs to a control-character escape',
        code: `echo $'${BS}cu0041'\n`,
        languageOptions: BASH_3_2,
      },
      {
        name: 'a u escape with no hex digit is literal',
        code: `echo $'${BS}uxyz'\n`,
        languageOptions: BASH_3_2,
      },
      { name: 'other escapes', code: `echo $'${BS}x41${BS}n${BS}t'\n`, languageOptions: BASH_3_2 },
      {
        name: 'the text in a printf format',
        code: `printf '${E_ACUTE}'\n`,
        languageOptions: BASH_3_2,
      },
    ],
    invalid: [
      {
        name: '(a) U+00E9 at bash 3.2 needs 4.3',
        code: `echo $'${E_ACUTE}'\n`,
        languageOptions: BASH_3_2,
        errors: [
          reported('unicodeEscape', E_ACUTE, E_ACUTE_OCTAL, 'bash 4.3 or newer', 'bash 3.2', 6, 15),
        ],
      },
      {
        name: '(a) U+00E9 at bash 4.2 is decoded to Latin-1',
        code: `echo $'${E_ACUTE}'\n`,
        languageOptions: { minBashVersion: '4.2' },
        errors: [
          reported(
            'unicodeEscapeLatin1',
            E_ACUTE,
            E_ACUTE_OCTAL,
            'bash 4.3 or newer',
            'bash 4.2',
            6,
            15,
          ),
        ],
      },
      {
        name: '(a) U+2713 at bash 4.1 needs 4.2',
        code: `echo $'${CHECK}'\n`,
        languageOptions: { minBashVersion: '4.1' },
        errors: [
          reported('unicodeEscape', CHECK, CHECK_OCTAL, 'bash 4.2 or newer', 'bash 4.1', 6, 15),
        ],
      },
      {
        name: '(a) an eight-digit escape',
        code: `echo $'${PARTY}'\n`,
        languageOptions: BASH_3_2,
        errors: [
          reported('unicodeEscape', PARTY, PARTY_OCTAL, 'bash 4.2 or newer', 'bash 3.2', 6, 19),
        ],
      },
      {
        name: '(a) one report per string, naming the escape that needs the newest release',
        code: `echo $'x${CHECK}${E_ACUTE}'\n`,
        languageOptions: { minBashVersion: '4.2' },
        errors: [
          reported(
            'unicodeEscapeLatin1',
            E_ACUTE,
            E_ACUTE_OCTAL,
            'bash 4.3 or newer',
            'bash 4.2',
            6,
            22,
          ),
        ],
      },
      {
        name: '(a) multibyte text before the string keeps the column in UTF-16 units',
        code: `echo "🎉 日本" $'${CHECK}' é\n`,
        languageOptions: BASH_3_2,
        errors: [
          reported('unicodeEscape', CHECK, CHECK_OCTAL, 'bash 4.2 or newer', 'bash 3.2', 14, 23),
        ],
      },
    ],
  });
});
