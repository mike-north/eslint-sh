/**
 * `sh/compat/no-double-bracket` fixtures in the compat discipline of
 * design/RULES.md: (a) `[[` under POSIX sh reports, (b) under a target that has
 * it (every Bash, mksh and zsh) is clean, (c) the portable alternatives are
 * clean. Expected values are written by hand. What dash actually does with
 * these fixtures is `posix-gates-real-shell.test.ts`.
 *
 * @see https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html — section 2.4
 * @see ../../../../design/POSIX-PORTABLE-SCOPE.md
 */
import { describe } from 'vitest';
import { noDoubleBracket } from '../../src/rules/compat/no-double-bracket.js';
import { runShellRuleTests } from '../rule-tester.js';

const POSIX = { dialect: 'posix' } as const;

/** One report on the `[[` word, two columns wide, at `line:column`. */
function reported(line: number, column: number) {
  return {
    messageId: 'doubleBracket',
    data: { target: 'POSIX sh' },
    line,
    column,
    endLine: line,
    endColumn: column + 2,
  };
}

describe('sh/compat/no-double-bracket', () => {
  runShellRuleTests('compat/no-double-bracket', noDoubleBracket, {
    valid: [
      { name: '(b) bash with no shellVersion', code: '[[ "$a" == b ]]\n' },
      {
        name: '(b) every bash has it, so bash 3.2 is clean',
        code: '[[ "$a" == b ]]\n',
        languageOptions: { dialect: 'bash', shellVersion: '3.2' },
      },
      { name: '(b) bats', code: '[[ "$a" == b ]]\n', languageOptions: { dialect: 'bats' } },
      { name: '(b) mksh', code: '[[ "$a" == b ]]\n', languageOptions: { dialect: 'mksh' } },
      { name: '(b) zsh', code: '[[ "$a" == b ]]\n', languageOptions: { dialect: 'zsh' } },
      { name: '(c) a [ test', code: 'if [ "$a" = b ]; then :; fi\n', languageOptions: POSIX },
      {
        name: '(c) case for pattern matching',
        code: 'case "$a" in b*) echo y ;; esac\n',
        languageOptions: POSIX,
      },
      { name: 'an argument, not a command', code: 'echo [[ a ]]\n', languageOptions: POSIX },
      {
        name: 'the then body of a -n test of a version variable',
        code: 'if [ -n "${ZSH_VERSION-}" ]; then\n  [[ -o nomatch ]]\nfi\n',
        languageOptions: POSIX,
      },
      {
        name: 'the else body of a -z test of a version variable',
        code: 'if [ -z "$BASH_VERSION" ]; then :; else [[ a ]]; fi\n',
        languageOptions: POSIX,
      },
      {
        name: 'the right side of && after a -n test',
        code: '[ -n "${KSH_VERSION:-}" ] && [[ a ]]\n',
        languageOptions: POSIX,
      },
      {
        name: 'the right side of || after a -z test',
        code: 'test -z "${BASH_VERSION}" || [[ a ]]\n',
        languageOptions: POSIX,
      },
      {
        name: 'after an early exit unless the shell is zsh',
        code: '[ -n "${ZSH_VERSION-}" ] || exit 0\n[[ -o nomatch ]]\n',
        languageOptions: POSIX,
      },
      {
        name: 'after an early return in a function body',
        code: 'f() {\n  [ -z "${BASH_VERSION-}" ] && return\n  [[ a ]]\n}\n',
        languageOptions: POSIX,
      },
      { name: 'quoted as an argument', code: "echo '[['\n", languageOptions: POSIX },
      {
        name: 'command -v asks about the word without running it',
        code: 'command -v [[\n',
        languageOptions: POSIX,
      },
    ],
    invalid: [
      {
        name: '(a) a bare test',
        code: '[[ "$a" == b ]]\n',
        languageOptions: POSIX,
        errors: [reported(1, 1)],
      },
      {
        name: '(a) the condition of an if, as in the issue',
        code: 'if [[ "$1" == "x" ]]; then echo hi; fi\n',
        languageOptions: POSIX,
        errors: [reported(1, 4)],
      },
      {
        name: '(a) a shellVersion does not make it available',
        code: '[[ a ]]\n',
        languageOptions: { dialect: 'posix', shellVersion: '5.2' },
        errors: [reported(1, 1)],
      },
      {
        name: '(a) negated',
        code: '! [[ a ]]\n',
        languageOptions: POSIX,
        errors: [reported(1, 3)],
      },
      {
        name: '(a) && inside the expression still reports one [[',
        code: '[[ a && b ]]\n',
        languageOptions: POSIX,
        errors: [reported(1, 1)],
      },
      {
        name: '(a) || inside the expression still reports one [[',
        code: '[[ a || b ]]\n',
        languageOptions: POSIX,
        errors: [reported(1, 1)],
      },
      {
        name: '(a) two tests are two findings',
        code: '[[ a ]] && [[ b ]]\n',
        languageOptions: POSIX,
        errors: [reported(1, 1), reported(1, 12)],
      },
      {
        name: '(a) inside a function body',
        code: 'f() {\n  [[ a ]]\n}\n',
        languageOptions: POSIX,
        errors: [reported(2, 3)],
      },
      {
        name: '(a) inside a command substitution',
        code: 'x=$([[ a ]] && echo y)\n',
        languageOptions: POSIX,
        errors: [reported(1, 5)],
      },
      {
        name: '(a) the then body of a test of another variable is not a shell branch',
        code: 'if [ -n "$FOO" ]; then [[ a ]]; fi\n',
        languageOptions: POSIX,
        errors: [reported(1, 24)],
      },
      {
        name: '(a) the then body of a -z test runs on dash',
        code: 'if [ -z "$BASH_VERSION" ]; then [[ a ]]; fi\n',
        languageOptions: POSIX,
        errors: [reported(1, 33)],
      },
      {
        name: '(a) the else body of a -n test runs on dash',
        code: 'if [ -n "$BASH_VERSION" ]; then :; else [[ a ]]; fi\n',
        languageOptions: POSIX,
        errors: [reported(1, 41)],
      },
      {
        name: '(a) a negated test is not a shell branch',
        code: 'if ! [ -n "$BASH_VERSION" ]; then [[ a ]]; fi\n',
        languageOptions: POSIX,
        errors: [reported(1, 35)],
      },
      {
        name: '(a) the right side of || after a -n test runs on dash',
        code: '[ -n "$BASH_VERSION" ] || [[ a ]]\n',
        languageOptions: POSIX,
        errors: [reported(1, 27)],
      },
      {
        name: '(a) a use before the early exit runs on dash',
        code: '[[ a ]]\n[ -n "$ZSH_VERSION" ] || exit 0\n',
        languageOptions: POSIX,
        errors: [reported(1, 1)],
      },
      {
        name: '(a) an early exit inside a function does not guard the file',
        code: 'f() { [ -n "$ZSH_VERSION" ] || return; }\n[[ a ]]\n',
        languageOptions: POSIX,
        errors: [reported(2, 1)],
      },
      {
        name: '(a) an elif under a shell branch is not in that branch',
        code: 'if [ -n "$ZSH_VERSION" ]; then :; elif [[ a ]]; then :; fi\n',
        languageOptions: POSIX,
        errors: [reported(1, 40)],
      },
      {
        name: '(a) through the command wrapper, reporting the [[ word',
        code: 'command [[ a ]]\n',
        languageOptions: POSIX,
        errors: [reported(1, 9)],
      },
      {
        name: '(a) multibyte text before the word keeps the column in UTF-16 units',
        code: 'echo "🎉 日本 é"; [[ a ]]\n',
        languageOptions: POSIX,
        errors: [reported(1, 17)],
      },
    ],
  });
});
