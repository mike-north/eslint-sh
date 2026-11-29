/**
 * `sh/require-tty-guard`: exactly which tests count as a TTY guard, which
 * redirections and pipes supply stdin, and how `read`'s options are read when
 * looking for `-u N`.
 *
 * - A TTY test is only `[ -t 0 ]`, `test -t 0` or `[[ -t 0 ]]`: another
 *   command with the same words, another unary operator, or another
 *   descriptor is not one.
 * - A guard outside the `if` condition or the left side of the `&&` does not
 *   guard, even when it comes earlier in the text.
 * - `<&0` duplicates stdin from itself, so it supplies nothing; a file that
 *   happens to be named `0` is still a file. `|&` is a pipe.
 * - `read`'s option parsing stops at the first non-option word, like bash's
 *   own, so `-u` after a variable name is a name, not an option. An attached
 *   option argument (`-t5`) does not consume the next word, and `-u0` is
 *   stdin. Only `read` has the `-u` exemption.
 *
 * Every expected value is written by hand from the rule's specification and
 * the fixture text. Columns are 1-based UTF-16 code-unit offsets, and each
 * suggestion `output` is the fixture with the reported statement wrapped in
 * `if [ -t 0 ]; then … fi`.
 *
 * @see design/RULES.md — Hygiene rules, `require-tty-guard`
 * @see packages/eslint-plugin/docs/rules/require-tty-guard.md
 * @see https://www.gnu.org/software/bash/manual/html_node/Bash-Builtins.html#index-read
 * @see https://www.gnu.org/software/bash/manual/html_node/Pipelines.html — `|&`
 * @see https://pubs.opengroup.org/onlinepubs/9699919799/basedefs/V1_chap12.html#tag_12_02 — utility syntax guidelines
 */
import { describe } from 'vitest';
import { requireTtyGuard } from '../src/rules/require-tty-guard.js';
import { runShellRuleTests } from './rule-tester.js';

/** A bash-dialect case, for `[[ ]]` and `|&`. */
const BASH = { dialect: 'bash' } as const;

/** One `unguardedInteractive` report with the single wrap suggestion. */
function unguarded(command: string, line: number, column: number, output: string) {
  return {
    messageId: 'unguardedInteractive',
    data: { command },
    line,
    column,
    suggestions: [{ messageId: 'wrapInTtyGuard', output }],
  };
}

/**
 * One `read` report on line 1 with no suggestion: the statement is an operand
 * of `&&`, whose exit status the wrapper would change.
 */
function unguardedOperand(column: number) {
  return {
    messageId: 'unguardedInteractive',
    data: { command: 'read' },
    line: 1,
    column,
    suggestions: [],
  };
}

describe('sh/require-tty-guard guard and input recognition', () => {
  runShellRuleTests('require-tty-guard', requireTtyGuard, {
    valid: [
      {
        name: 'a pipe that also carries stderr feeds read',
        code: 'echo a |& read x\n',
        languageOptions: BASH,
      },
      { name: 'a file named 0 is still a file', code: 'read x < 0\n' },
      {
        name: 'an escaped zero operand in a conditional tests stdin',
        code: 'if [[ -t \\0 ]]; then read answer; fi\n',
        languageOptions: BASH,
      },
      { name: 'an escaped nonzero duplication supplies stdin', code: 'read answer 0<&\\3\n' },
      {
        name: 'an attached option argument does not consume the -u that follows',
        code: 'read -t5 -u 3 x\n',
      },
      {
        name: 'a final nonzero read descriptor supplies input',
        code: 'read -u 0 -u 3 answer\n',
      },
      {
        name: 'a known one-word prompt leaves the later descriptor visible',
        code: 'read -p "PATH=~" -u 3 answer\n',
      },
    ],
    invalid: [
      {
        name: 'a command other than [ or test with the words -t 0 is not a TTY test',
        code: 'echo -t 0 && read x\n',
        errors: [unguardedOperand(14)],
      },
      {
        name: 'another unary operator of [ on 0 is not a TTY test',
        code: '[ -n 0 ] && read x\n',
        errors: [unguardedOperand(13)],
      },
      {
        name: 'another unary operator of [[ ]] on 0 is not a TTY test',
        code: '[[ -n 0 ]] && read x\n',
        languageOptions: BASH,
        errors: [unguardedOperand(15)],
      },
      {
        name: '[[ -t 1 ]] tests another descriptor',
        code: '[[ -t 1 ]] && read x\n',
        languageOptions: BASH,
        errors: [unguardedOperand(15)],
      },
      {
        name: 'a guard before an if, outside its condition, does not guard its body',
        code: '[ -t 0 ]\nif true; then read x; fi\n',
        errors: [
          unguarded('read', 2, 15, '[ -t 0 ]\nif true; then if [ -t 0 ]; then read x; fi; fi\n'),
        ],
      },
      {
        name: 'a guard earlier in the left side of && does not guard a read beside it',
        code: '{ [ -t 0 ]; read x; } && echo ok\n',
        errors: [
          unguarded('read', 1, 13, '{ [ -t 0 ]; if [ -t 0 ]; then read x; fi; } && echo ok\n'),
        ],
      },
      {
        name: '<&0 duplicates stdin from itself and supplies nothing',
        code: 'read x <&0\n',
        errors: [unguarded('read', 1, 1, 'if [ -t 0 ]; then read x <&0; fi\n')],
      },
      ...['foo', 'p', '0-'].map((target) => ({
        name: `the duplication of ${target} cannot be safely skipped by a TTY guard`,
        code: `read answer 0<&${target}\n`,
        languageOptions: BASH,
        errors: [unguardedOperand(1)],
      })),
      {
        name: 'a final zero descriptor restores stdin after a nonzero descriptor',
        code: 'read -u 0 -u 3 -u 0 answer\n',
        errors: [unguardedOperand(1)],
      },
      ...['00', '+0', '-0'].map((fd) => ({
        name: `the final numeric zero descriptor ${fd} reads stdin`,
        code: `read -u 0 -u ${fd} answer\n`,
        errors: [unguarded('read', 1, 1, `if [ -t 0 ]; then read -u 0 -u ${fd} answer; fi\n`)],
      })),
      {
        name: 'an unresolved final read descriptor may still be stdin',
        code: 'read -u 0 -u "$1" answer\n',
        errors: [unguardedOperand(1)],
      },
      {
        name: 'an unresolved assignment-shaped prompt hides later option processing',
        code: 'read -p PATH=~ -u 3 answer\n',
        errors: [unguardedOperand(1)],
      },
      {
        name: 'an escaped zero duplication still reads the original stdin',
        code: 'read answer 0<&\\0\n',
        errors: [unguarded('read', 1, 1, 'if [ -t 0 ]; then read answer 0<&\\0; fi\n')],
      },
      {
        name: 'an unresolved duplication may still read the original stdin',
        code: 'read answer 0<&"$fd"\n',
        errors: [unguardedOperand(1)],
      },
      {
        name: '-u0 with the descriptor attached is stdin',
        code: 'read -u0 x\n',
        errors: [unguarded('read', 1, 1, 'if [ -t 0 ]; then read -u0 x; fi\n')],
      },
      {
        name: 'option parsing stops at the first variable name, so a later -u is a name',
        code: 'read x -u 3\n',
        errors: [unguarded('read', 1, 1, 'if [ -t 0 ]; then read x -u 3; fi\n')],
      },
      {
        name: 'an unresolved word in option position may choose another descriptor',
        code: 'read "$name"\n',
        errors: [unguardedOperand(1)],
      },
      {
        name: 'a later unresolved option can override a literal -u0',
        code: 'read -u0 "$arg" answer\n',
        errors: [unguardedOperand(1)],
      },
      {
        name: 'an unresolved option operand may add another argument with -u',
        code: 'read -p "$@" answer\n',
        errors: [unguardedOperand(1)],
      },
      {
        name: 'a read with options and no variable name reads stdin into REPLY',
        code: 'read -r\n',
        errors: [unguarded('read', 1, 1, 'if [ -t 0 ]; then read -r; fi\n')],
      },
      {
        name: 'the -u exemption belongs to read, not to other configured commands',
        code: 'confirm -u 3\n',
        options: [{ commands: ['confirm'] }],
        errors: [unguarded('confirm', 1, 1, 'if [ -t 0 ]; then confirm -u 3; fi\n')],
      },
    ],
  });
});
