/**
 * `sh/compat/no-brace-sequence-padding-step` fixtures in the compat discipline
 * of design/RULES.md: (a) a zero-padded or stepped brace sequence under a
 * target that lacks it reports, (b) the same under a target that has it is
 * clean, (c) the suggested loops and every word that is not a Bash 4.0
 * sequence are clean. Expected values are written by hand from what Bash 3.2
 * and 5.3 do with each word (probe `brace-pad-step`, and the differential
 * check recorded with the rule's docs): the gate is Bash 4.0, and the report is
 * the whole word.
 *
 * @see https://www.gnu.org/software/bash/manual/html_node/Brace-Expansion.html
 */
import { describe } from 'vitest';
import { noBraceSequencePaddingStep } from '../../src/rules/compat/no-brace-sequence-padding-step.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', shellVersion: '3.2' } as const;

/** One report on line 1, columns `column`..`endColumn`. */
function reported(
  messageId: 'padded' | 'stepped' | 'posixPadded' | 'posixStepped',
  sequence: string,
  column: number,
  endColumn: number,
  target = 'bash 3.2',
) {
  return {
    messageId,
    data: { required: 'bash 4.0 or newer', target, sequence },
    line: 1,
    column,
    endLine: 1,
    endColumn,
  };
}

describe('sh/compat/no-brace-sequence-padding-step', () => {
  runShellRuleTests('compat/no-brace-sequence-padding-step', noBraceSequencePaddingStep, {
    valid: [
      // (b) targets that have both forms
      {
        name: '(b) bash 4.0, padded and stepped',
        code: 'echo {01..03} {1..9..4}\n',
        languageOptions: { shellVersion: '4.0' },
      },
      { name: '(b) shellVersion unset', code: 'echo {01..03} {1..9..4}\n' },
      {
        name: '(b) mksh has no gate data',
        code: 'echo {01..03} {1..9..4}\n',
        languageOptions: { dialect: 'mksh', shellVersion: '3.2' },
      },
      // (c) the suggested loops
      {
        name: '(c) the padded loop',
        code: 'i=1; while [ "$i" -le 3 ]; do printf \'%02d\\n\' "$i"; i=$((i + 1)); done\n',
        languageOptions: BASH_3_2,
      },
      {
        name: '(c) the stepped loop',
        code: 'i=1; while [ "$i" -le 9 ]; do echo "$i"; i=$((i + 4)); done\n',
        languageOptions: BASH_3_2,
      },
      // sequences that are the same on every Bash
      { name: 'plain numeric sequence', code: 'echo {1..3}\n', languageOptions: BASH_3_2 },
      { name: 'letter sequence', code: 'echo {a..c}\n', languageOptions: BASH_3_2 },
      { name: 'descending sequence', code: 'echo {3..1} {c..a}\n', languageOptions: BASH_3_2 },
      {
        name: 'a lone zero is not padding',
        code: 'echo {0..3} {-0..2}\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'a signed sequence without padding, a plus sign hiding no zeros from Bash 3.2',
        code: 'echo {+1..3} {-1..1} {+01..3} {1..+01}\n',
        languageOptions: BASH_3_2,
      },
      { name: 'a comma list', code: 'echo {a,b,c} {01,02}\n', languageOptions: BASH_3_2 },
      // text that only looks like a sequence
      { name: 'single-quoted', code: "echo '{01..10}' '{1..9..4}'\n", languageOptions: BASH_3_2 },
      { name: 'double-quoted', code: 'echo "{01..10}" "{1..9..4}"\n', languageOptions: BASH_3_2 },
      { name: 'ANSI-C quoted', code: "echo $'{01..10}'\n", languageOptions: BASH_3_2 },
      { name: 'opening brace escaped', code: 'echo \\{01..10}\n', languageOptions: BASH_3_2 },
      { name: 'closing brace escaped', code: 'echo {01..10\\}\n', languageOptions: BASH_3_2 },
      { name: 'a quote inside the braces', code: 'echo {01..0"3"}\n', languageOptions: BASH_3_2 },
      { name: 'in a comment', code: 'echo x # {01..10}\n', languageOptions: BASH_3_2 },
      // not sequences in any Bash
      {
        name: 'a variable endpoint',
        code: 'echo {01..$n} {1..9..$s}\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'a missing endpoint',
        code: 'echo {01..} {..03} {01..03..}\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'a non-integer step',
        code: 'echo {1..9..x} {1..9..1.5}\n',
        languageOptions: BASH_3_2,
      },
      { name: 'mixed endpoints', code: 'echo {a..5..2} {1..e..2}\n', languageOptions: BASH_3_2 },
      {
        name: 'a multi-character letter endpoint',
        code: 'echo {ab..cd..2}\n',
        languageOptions: BASH_3_2,
      },
      { name: 'spaces inside', code: 'echo { 01..03} {01..03 }\n', languageOptions: BASH_3_2 },
      { name: 'an unterminated brace', code: 'echo {01..03\n', languageOptions: BASH_3_2 },
      // positions where the shell does no brace expansion
      { name: 'a plain assignment', code: 'a={01..03}\n', languageOptions: BASH_3_2 },
      { name: 'a command prefix assignment', code: 'A={01..03} cmd\n', languageOptions: BASH_3_2 },
      {
        name: 'a case subject and pattern',
        code: 'case {01..03} in {01..03}) :;; esac\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'operands of [[ ]]',
        code: '[[ {01..03} == {01..03} ]]\n',
        languageOptions: BASH_3_2,
      },
      { name: 'a here-string', code: 'cat <<< {01..03}\n', languageOptions: BASH_3_2 },
      {
        name: 'a here-document body',
        code: 'cat <<EOF\n{01..03}\nEOF\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'a multi-result redirection target is an ambiguous redirect on every Bash',
        code: 'echo x > out{01..03}\n: > out{1..3..1}\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'a redirection target with another brace group, whose product is not counted',
        code: ': > out{01..01}{a,b}\n: > out{01..01}{1..2}\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'a padded descriptor duplication names the same descriptor on every Bash',
        code: 'echo hi >&{01..01}\necho hi 2>&{02..02}\ncat <&{00..00}\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'a negative number in a descriptor position is an ambiguous redirect on both Bashes',
        code: 'echo hi 2>&{-01..-01}\ncat <&{-01..-01}\necho hi 3>&{-01..-01}\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'a padded zero, written with a minus sign, is descriptor 0 on both Bashes',
        code: 'echo hi >&{-00..-00}\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'code inside a quoted eval or trap string is not seen',
        code: "eval 'echo {01..03}'\ntrap 'echo {1..9..4}' EXIT\n",
        languageOptions: BASH_3_2,
      },
      {
        name: 'a here-string with a one-word sequence',
        code: 'cat <<< {01..01}\n',
        languageOptions: BASH_3_2,
      },
      // numbers past the 64-bit bounds leave the word literal on Bash 5.3
      {
        name: 'a step past 64 bits',
        code: 'echo {1..3..999999999999999999999} {a..c..999999999999999999999}\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'a step of the most negative 64-bit value, which Bash 5.3 leaves literal',
        code: 'echo {1..3..-9223372036854775808}\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'endpoints in range whose distance is not, literal on Bash 5.3',
        code: 'echo {-1..9223372036854775807..9223372036854775807} {9223372036854775807..-1..1}\n',
        languageOptions: BASH_3_2,
      },
      {
        name: 'an endpoint past 64 bits, padded or not',
        code: 'echo {01..9223372036854775808} {1..99999999999999999999} {-9223372036854775809..-9223372036854775808}\n',
        languageOptions: BASH_3_2,
      },

      { name: 'a keyed array element', code: 'a=(a [5]={01..03})\n', languageOptions: BASH_3_2 },
      {
        name: 'a parameter-expansion word',
        code: 'echo ${v:-{01..03}}\n',
        languageOptions: BASH_3_2,
      },
    ],
    invalid: [
      {
        name: '(a) padded at bash 3.2',
        code: 'echo {01..10}\n',
        languageOptions: BASH_3_2,
        errors: [reported('padded', '{01..10}', 6, 14)],
      },
      {
        name: '(a) stepped at bash 3.2',
        code: 'echo {1..10..2}\n',
        languageOptions: BASH_3_2,
        errors: [reported('stepped', '{1..10..2}', 6, 16)],
      },
      {
        name: '(a) stepped letters',
        code: 'echo {a..e..2}\n',
        languageOptions: BASH_3_2,
        errors: [reported('stepped', '{a..e..2}', 6, 15)],
      },
      {
        name: '(a) padded on the end only',
        code: 'echo {1..03}\n',
        languageOptions: BASH_3_2,
        errors: [reported('padded', '{1..03}', 6, 13)],
      },
      {
        name: '(a) padded negative start',
        code: 'echo {-01..1}\n',
        languageOptions: BASH_3_2,
        errors: [reported('padded', '{-01..1}', 6, 14)],
      },
      {
        name: '(a) padded and stepped reads as stepped',
        code: 'echo {01..09..2}\n',
        languageOptions: BASH_3_2,
        errors: [reported('stepped', '{01..09..2}', 6, 17)],
      },
      {
        name: '(a) a step of zero or a negative step is still a step',
        code: 'echo {1..4..0} {1..5..-2}\n',
        languageOptions: BASH_3_2,
        errors: [
          reported('stepped', '{1..4..0}', 6, 15),
          reported('stepped', '{1..5..-2}', 16, 26),
        ],
      },
      {
        name: '(a) inside a larger word',
        code: 'echo file{01..03}.txt\n',
        languageOptions: BASH_3_2,
        errors: [reported('padded', '{01..03}', 6, 22)],
      },
      {
        name: '(a) beside a quoted part',
        code: 'echo {01..03}"$x"\n',
        languageOptions: BASH_3_2,
        errors: [reported('padded', '{01..03}', 6, 18)],
      },
      {
        name: '(a) nested in a comma list',
        code: 'echo {a,{01..02}}\n',
        languageOptions: BASH_3_2,
        errors: [reported('padded', '{01..02}', 6, 18)],
      },
      {
        name: '(a) after an escaped backslash the brace is live',
        code: 'echo \\\\{01..03}\n',
        languageOptions: BASH_3_2,
        errors: [reported('padded', '{01..03}', 6, 16)],
      },
      {
        name: '(a) one report per word, for the first sequence',
        code: 'echo a{01..02}b{1..9..4}\n',
        languageOptions: BASH_3_2,
        errors: [reported('padded', '{01..02}', 6, 25)],
      },
      {
        name: '(a) each word reports',
        code: 'echo {01..03} {a..c} {1..9..4}\n',
        languageOptions: BASH_3_2,
        errors: [reported('padded', '{01..03}', 6, 14), reported('stepped', '{1..9..4}', 22, 31)],
      },
      {
        name: '(a) a for list',
        code: 'for i in {01..03}; do :; done\n',
        languageOptions: BASH_3_2,
        errors: [reported('padded', '{01..03}', 10, 18)],
      },
      {
        name: '(a) a select list',
        code: 'select i in {1..9..4}; do :; done\n',
        languageOptions: BASH_3_2,
        errors: [reported('stepped', '{1..9..4}', 13, 22)],
      },
      {
        name: '(a) an array literal element',
        code: 'a=({01..03})\n',
        languageOptions: BASH_3_2,
        errors: [reported('padded', '{01..03}', 4, 12)],
      },
      {
        name: '(a) a declare operand, which is brace-expanded',
        code: 'declare d={01..03}\n',
        languageOptions: BASH_3_2,
        errors: [reported('padded', '{01..03}', 11, 19)],
      },
      {
        name: '(a) a command substitution',
        code: 'x=$(echo {01..03})\n',
        languageOptions: BASH_3_2,
        errors: [reported('padded', '{01..03}', 10, 18)],
      },
      {
        name: '(a) a word-list element after a quoted word',
        code: "echo 'x' {01..03}\n",
        languageOptions: BASH_3_2,
        errors: [reported('padded', '{01..03}', 10, 18)],
      },
      {
        name: '(a) the largest 64-bit step and endpoints are still sequences',
        code: 'echo {1..3..9223372036854775807} {9223372036854775806..9223372036854775807..1}\n',
        languageOptions: BASH_3_2,
        errors: [
          reported('stepped', '{1..3..9223372036854775807}', 6, 33),
          reported('stepped', '{9223372036854775806..9223372036854775807..1}', 34, 79),
        ],
      },
      {
        name: '(a) leading zeros do not count towards the 64-bit bound',
        code: 'echo {1..00000000000000000003} {1..3..00000000000000000001}\n',
        languageOptions: BASH_3_2,
        errors: [
          reported('padded', '{1..00000000000000000003}', 6, 31),
          reported('stepped', '{1..3..00000000000000000001}', 32, 60),
        ],
      },
      {
        name: '(a) a one-word padded redirection target: out1 on Bash 3.2, out01 on 5.3',
        code: ': > out{01..01}\n',
        languageOptions: BASH_3_2,
        errors: [reported('padded', '{01..01}', 5, 16)],
      },
      {
        name: '(a) a one-word stepped redirection target: literal on Bash 3.2, out1 on 5.3',
        code: ': > out{1..3..5}\n: > out{a..a..2}\n',
        languageOptions: BASH_3_2,
        errors: [
          { ...reported('stepped', '{1..3..5}', 5, 17) },
          { ...reported('stepped', '{a..a..2}', 5, 17), line: 2, endLine: 2 },
        ],
      },
      {
        name: '(a) a one-word redirection target under posix',
        code: ': > out{01..01}\n',
        languageOptions: { dialect: 'posix' },
        errors: [reported('posixPadded', '{01..01}', 5, 16, 'POSIX sh')],
      },
      {
        name: '(a) distance exactly 2^63-1 is still a sequence',
        code: 'echo {0..9223372036854775807..9223372036854775807} {9223372036854775807..0..9223372036854775807}\n',
        languageOptions: BASH_3_2,
        errors: [
          reported('stepped', '{0..9223372036854775807..9223372036854775807}', 6, 51),
          reported('stepped', '{9223372036854775807..0..9223372036854775807}', 52, 97),
        ],
      },
      {
        name: '(a) a first endpoint of -2^63 is still a sequence',
        code: 'echo {-9223372036854775808..-9223372036854775807..1} {-9223372036854775808..-1..9223372036854775807}\n',
        languageOptions: BASH_3_2,
        errors: [
          reported('stepped', '{-9223372036854775808..-9223372036854775807..1}', 6, 53),
          reported('stepped', '{-9223372036854775808..-1..9223372036854775807}', 54, 101),
        ],
      },
      {
        name: '(a) a stepped descriptor duplication still differs: literal on 3.2, descriptor 1 on 5.3',
        code: 'echo hi >&{1..3..5}\n',
        languageOptions: BASH_3_2,
        errors: [reported('stepped', '{1..3..5}', 11, 20)],
      },
      {
        name: '(a) a descriptor duplication with a prefix names a file, so padding matters',
        code: 'echo hi >&out{01..01}\n',
        languageOptions: BASH_3_2,
        errors: [reported('padded', '{01..01}', 11, 22)],
      },
      {
        name: '(a) a bare >& with a negative number writes a file: -1 on 3.2, -01 on 5.3',
        code: 'echo hi >&{-01..-01}\n',
        languageOptions: BASH_3_2,
        errors: [reported('padded', '{-01..-01}', 11, 21)],
      },
      {
        name: '(a) &> with a negative number writes a file: -1 on 3.2, -01 on 5.3',
        code: 'echo hi &>{-01..-01}\n',
        languageOptions: BASH_3_2,
        errors: [reported('padded', '{-01..-01}', 11, 21)],
      },
      {
        name: '(a) a stepped descriptor with a descriptor prefix or <& still differs: an error on 3.2, a descriptor on 5.3',
        code: 'echo hi 3>&{1..3..5}\ncat <&{0..0..2}\n',
        languageOptions: BASH_3_2,
        errors: [
          reported('stepped', '{1..3..5}', 12, 21),
          { ...reported('stepped', '{0..0..2}', 7, 16), line: 2, endLine: 2 },
        ],
      },
      {
        name: '(a) bash 3.0 is older than the gate',
        code: 'echo {01..03}\n',
        languageOptions: { dialect: 'bash', shellVersion: '3.0' },
        errors: [reported('padded', '{01..03}', 6, 14, 'bash 3.0')],
      },
      {
        name: '(a) posix, any version, reads as no brace expansion',
        code: 'echo {01..03} {1..9..4}\n',
        languageOptions: { dialect: 'posix', shellVersion: '5.2' },
        errors: [
          reported('posixPadded', '{01..03}', 6, 14, 'POSIX sh'),
          reported('posixStepped', '{1..9..4}', 15, 24, 'POSIX sh'),
        ],
      },
      {
        name: '(a) multibyte text before the word keeps the column in UTF-16 units',
        code: 'echo "🎉 日本"; echo {01..03} # é\n',
        languageOptions: BASH_3_2,
        errors: [reported('padded', '{01..03}', 20, 28)],
      },
    ],
  });
});
