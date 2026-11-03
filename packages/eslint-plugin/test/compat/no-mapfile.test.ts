/**
 * `sh/compat/no-mapfile` fixtures (issue #151 criteria 4 and 5), in the
 * compat fixture discipline of design/RULES.md: (a) `mapfile`/`readarray`
 * under a target that lacks them reports, (b) the same under a target that
 * has them is clean, (c) the suggested `while IFS= read -r` loop is clean.
 *
 * Every expected value is written by hand: the reported node is the whole
 * command, and the suggestion's output is the fixture with that command
 * replaced by the brace-grouped read loop. A last suite runs the original and
 * the suggested script under the local Bash and checks both fill the array
 * with the same, hand-written elements.
 *
 * @see design/RULES.md — Version-compat packs (`compat/*`)
 */
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { noMapfile } from '../../src/rules/compat/no-mapfile.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', shellVersion: '3.2' } as const;
const POSIX = { dialect: 'posix' } as const;

/** The loop the suggestion writes for `array`, as the rule spells it. */
function loop(array: string): string {
  return `{ ${array}=(); while IFS= read -r || [ -n "$REPLY" ]; do ${array}+=("$REPLY"); done; }`;
}

/** One report spanning `column`..`endColumn` on `line`, for `command` against `target`. */
function reported(
  command: string,
  target: string,
  [line, column, endColumn]: readonly [number, number, number],
  suggestions: readonly { readonly array: string; readonly output: string }[] = [],
) {
  return {
    messageId: 'mapfile',
    data: { command, required: 'bash 4.0 or newer', target },
    line,
    column,
    endLine: line,
    endColumn,
    suggestions: suggestions.map(({ array, output }) => ({
      messageId: 'useReadLoop',
      data: { array },
      output,
    })),
  };
}

describe('sh/compat/no-mapfile', () => {
  runShellRuleTests('compat/no-mapfile', noMapfile, {
    valid: [
      // (b) legal version → clean.
      {
        name: '(b) mapfile at bash 4.0',
        code: 'mapfile -t lines < in.txt\n',
        languageOptions: { shellVersion: '4.0' },
      },
      {
        name: '(b) readarray at bash 5',
        code: 'readarray -t lines < in.txt\n',
        languageOptions: { shellVersion: '5' },
      },
      { name: '(b) shellVersion unset means the newest bash', code: 'mapfile -t lines < in.txt\n' },
      {
        name: '(b) zsh has no gate data, so no report',
        code: 'mapfile -t lines < in.txt\n',
        languageOptions: { dialect: 'zsh', shellVersion: '3.2' },
      },
      // (c) the suggested alternative → clean.
      {
        name: '(c) the read loop at bash 3.2',
        code: `${loop('lines')} < in.txt\n`,
        languageOptions: BASH_3_2,
      },
      {
        name: '(c) a plain while IFS= read -r loop under posix',
        code: 'while IFS= read -r line; do printf "%s\\n" "$line"; done < in.txt\n',
        languageOptions: POSIX,
      },
      // Not the builtin.
      {
        name: 'the word as an argument',
        code: 'echo mapfile readarray\n',
        languageOptions: BASH_3_2,
      },
      { name: 'a dynamic command word', code: '"$cmd" -t lines\n', languageOptions: BASH_3_2 },
    ],
    invalid: [
      // (a) illegal version → report, with the loop suggested where it is exact.
      {
        name: '(a) mapfile -t NAME with a redirection at bash 3.2',
        code: 'mapfile -t lines < in.txt\n',
        languageOptions: BASH_3_2,
        errors: [
          reported(
            'mapfile',
            'bash 3.2',
            [1, 1, 17],
            [{ array: 'lines', output: `${loop('lines')} < in.txt\n` }],
          ),
        ],
      },
      {
        name: '(a) readarray -t NAME in a pipeline',
        code: 'git ls-files | readarray -t files\n',
        languageOptions: BASH_3_2,
        errors: [
          reported(
            'readarray',
            'bash 3.2',
            [1, 16, 34],
            [{ array: 'files', output: `git ls-files | ${loop('files')}\n` }],
          ),
        ],
      },
      {
        name: '(a) mapfile -t with no name fills MAPFILE',
        code: 'mapfile -t <<< "$text"\n',
        languageOptions: { shellVersion: '3' },
        errors: [
          reported(
            'mapfile',
            'bash 3',
            [1, 1, 11],
            [{ array: 'MAPFILE', output: `${loop('MAPFILE')} <<< "$text"\n` }],
          ),
        ],
      },
      {
        name: '(a) a process substitution source',
        code: 'mapfile -t hosts < <(cat hosts.txt)\n',
        languageOptions: BASH_3_2,
        errors: [
          reported(
            'mapfile',
            'bash 3.2',
            [1, 1, 17],
            [{ array: 'hosts', output: `${loop('hosts')} < <(cat hosts.txt)\n` }],
          ),
        ],
      },
      {
        name: '(a) multibyte text around the command keeps ranges in UTF-16 units',
        // Emoji (2 UTF-16 units), CJK, and a combining mark (`e` + U+0301).
        code: 'echo "🎉"; mapfile -t rows < "日本 e\u0301.txt"\n',
        languageOptions: BASH_3_2,
        errors: [
          reported(
            'mapfile',
            'bash 3.2',
            [1, 12, 27],
            [
              {
                array: 'rows',
                output: `echo "🎉"; ${loop('rows')} < "日本 e\u0301.txt"\n`,
              },
            ],
          ),
        ],
      },
      {
        name: '(a) bats files are gated as bash',
        code: 'mapfile -t lines < in.txt\n',
        languageOptions: { dialect: 'bats', shellVersion: '3.2' },
        errors: [
          reported(
            'mapfile',
            'bash 3.2',
            [1, 1, 17],
            [{ array: 'lines', output: `${loop('lines')} < in.txt\n` }],
          ),
        ],
      },
      // (a) reported without a suggestion: no exact loop rewrite exists.
      {
        name: '(a) without -t each element keeps its newline: no suggestion',
        code: 'mapfile lines < in.txt\n',
        languageOptions: BASH_3_2,
        errors: [reported('mapfile', 'bash 3.2', [1, 1, 14])],
      },
      {
        name: '(a) other options: no suggestion',
        code: 'mapfile -t -n 10 lines < in.txt\n',
        languageOptions: BASH_3_2,
        errors: [reported('mapfile', 'bash 3.2', [1, 1, 23])],
      },
      {
        name: '(a) a dynamic array name: no suggestion',
        code: 'mapfile -t "$name" < in.txt\n',
        languageOptions: BASH_3_2,
        errors: [reported('mapfile', 'bash 3.2', [1, 1, 19])],
      },
      {
        name: '(a) a leading assignment: no suggestion',
        code: 'LC_ALL=C mapfile -t lines < in.txt\n',
        languageOptions: BASH_3_2,
        errors: [reported('mapfile', 'bash 3.2', [1, 1, 26])],
      },
      {
        name: '(a) through the command wrapper: reported, no suggestion',
        code: 'command mapfile -t lines < in.txt\n',
        languageOptions: BASH_3_2,
        errors: [reported('mapfile', 'bash 3.2', [1, 1, 25])],
      },
      {
        name: '(a) through the builtin wrapper: reported, no suggestion',
        code: 'builtin mapfile -t lines < in.txt\n',
        languageOptions: BASH_3_2,
        errors: [reported('mapfile', 'bash 3.2', [1, 1, 25])],
      },
      {
        name: '(a) posix has no arrays: reported at any version, no suggestion',
        code: 'mapfile -t lines < in.txt\n',
        languageOptions: { dialect: 'posix', shellVersion: '5.2' },
        errors: [reported('mapfile', 'POSIX sh', [1, 1, 17])],
      },
    ],
  });
});

/** Runs `script` under the local Bash and returns what it prints. */
function runBash(script: string, input: string): string {
  return execFileSync('bash', ['-c', script], { input, encoding: 'utf8' });
}

/** Prints the array's length and each element in brackets, one per line. */
const PRINT = 'printf "%s\\n" "${#a[@]}"; for e in "${a[@]}"; do printf "[%s]\\n" "$e"; done';

describe('the suggested loop fills the array as mapfile -t does', () => {
  it.each([
    ['trailing newline', 'one\n  two  \n\\three\n', '3\n[one]\n[  two  ]\n[\\three]\n'],
    ['no trailing newline', 'one\nlast', '2\n[one]\n[last]\n'],
    ['blank lines', '\n\nx\n', '3\n[]\n[]\n[x]\n'],
    ['multibyte', '🎉\n日本\né\n', '3\n[🎉]\n[日本]\n[é]\n'],
    ['empty input', '', '0\n'],
  ])('%s', (_name, input, expected) => {
    expect(runBash(`mapfile -t a; ${PRINT}`, input)).toBe(expected);
    expect(runBash(`${loop('a')}; ${PRINT}`, input)).toBe(expected);
  });
});

describe('the suggested loop assigns REPLY, which mapfile does not', () => {
  const SHOW_REPLY = 'printf "<%s>\\n" "${REPLY-unset}"';
  it.each([
    ['REPLY set beforehand', 'REPLY=kept; ', '<kept>\n', '<>\n'],
    ['REPLY unset beforehand', 'unset REPLY; ', '<unset>\n', '<>\n'],
  ])('%s', (_name, setup, afterMapfile, afterLoop) => {
    expect(runBash(`${setup}mapfile -t a; ${SHOW_REPLY}`, 'x\nlast')).toBe(afterMapfile);
    expect(runBash(`${setup}${loop('a')}; ${SHOW_REPLY}`, 'x\nlast')).toBe(afterLoop);
  });
});
