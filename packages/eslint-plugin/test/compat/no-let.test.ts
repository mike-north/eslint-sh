/**
 * `sh/compat/no-let` fixtures in the compat discipline of design/RULES.md:
 * (a) `let` under POSIX sh reports, (b) under a target that has it (every Bash,
 * mksh and zsh) is clean, (c) arithmetic expansion, the portable alternative, is
 * clean. Expected values are written by hand. What dash actually does with these
 * fixtures is `posix-gates-real-shell.test.ts`.
 *
 * @see https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html — section 2.9.1.4
 * @see ../../../../design/POSIX-PORTABLE-SCOPE.md
 */
import { describe } from 'vitest';
import { noLet } from '../../src/rules/compat/no-let.js';
import { runShellRuleTests } from '../rule-tester.js';

const POSIX = { dialect: 'posix' } as const;

/** One report on the `let` word, three columns wide, at `line:column`. */
function reported(line: number, column: number) {
  return {
    messageId: 'let',
    data: { target: 'POSIX sh' },
    line,
    column,
    endLine: line,
    endColumn: column + 3,
  };
}

describe('sh/compat/no-let', () => {
  runShellRuleTests('compat/no-let', noLet, {
    valid: [
      { name: '(b) bash with no shellVersion', code: 'let n=1+2\n' },
      {
        name: '(b) every bash has it, so bash 3.2 is clean',
        code: 'let n=1+2\n',
        languageOptions: { dialect: 'bash', shellVersion: '3.2' },
      },
      { name: '(b) bats', code: 'let n=1+2\n', languageOptions: { dialect: 'bats' } },
      { name: '(b) mksh', code: 'let n=1+2\n', languageOptions: { dialect: 'mksh' } },
      { name: '(b) zsh', code: 'let n=1+2\n', languageOptions: { dialect: 'zsh' } },
      { name: '(c) arithmetic expansion', code: 'n=$((1 + 2))\n', languageOptions: POSIX },
      {
        name: 'a function of that name in the file runs instead',
        code: 'let() { :; }\nlet n=1\n',
        languageOptions: POSIX,
      },
      {
        name: 'a call that precedes the function still runs it',
        code: 'g() { let n=1; }\nlet() { :; }\ng\n',
        languageOptions: POSIX,
      },
      {
        name: 'the exemption ignores execution order: this call fails on dash and stays silent',
        code: 'let n=1\nlet() { :; }\n',
        languageOptions: POSIX,
      },
      {
        name: 'a wrapper that only asks about the name runs nothing, with or without the function',
        code: 'let() { :; }\ncommand -v let\n',
        languageOptions: POSIX,
      },
      { name: 'an argument, not a command', code: 'echo let\n', languageOptions: POSIX },
      {
        name: 'a branch only bash enters',
        code: 'if [ -n "${BASH_VERSION-}" ]; then let n=1; fi\n',
        languageOptions: POSIX,
      },
      { name: 'a variable of that name', code: 'let=1\n', languageOptions: POSIX },
      {
        name: 'command -v asks about the word without running it',
        code: 'command -v let\n',
        languageOptions: POSIX,
      },
    ],
    invalid: [
      {
        name: '(a) a test with too few words is not a shell branch',
        code: 'if [ -n ]; then let n=1; fi\n',
        languageOptions: POSIX,
        errors: [reported(1, 17)],
      },
      {
        name: '(a) a bare test with too few words is not a shell branch',
        code: 'if test -n; then let n=1; fi\n',
        languageOptions: POSIX,
        errors: [reported(1, 18)],
      },
      {
        name: '(a) as in the issue',
        code: 'let n=1+2\n',
        languageOptions: POSIX,
        errors: [reported(1, 1)],
      },
      {
        name: '(a) a shellVersion does not make it available',
        code: 'let n=1\n',
        languageOptions: { dialect: 'posix', shellVersion: '5.2' },
        errors: [reported(1, 1)],
      },
      {
        name: '(a) a quoted expression',
        code: 'let "n = 1 + 2"\n',
        languageOptions: POSIX,
        errors: [reported(1, 1)],
      },
      {
        name: '(a) several expressions are one command',
        code: 'let a=1 b=2\n',
        languageOptions: POSIX,
        errors: [reported(1, 1)],
      },
      {
        name: '(a) the condition of an if',
        code: 'if let n=0; then :; fi\n',
        languageOptions: POSIX,
        errors: [reported(1, 4)],
      },
      {
        name: '(a) inside a function body',
        code: 'f() {\n  let n=1\n}\n',
        languageOptions: POSIX,
        errors: [reported(2, 3)],
      },
      {
        name: '(a) inside a command substitution',
        code: 'x=$(let n=1)\n',
        languageOptions: POSIX,
        errors: [reported(1, 5)],
      },
      {
        name: '(a) through the command wrapper, reporting the let word',
        code: 'command let n=1\n',
        languageOptions: POSIX,
        errors: [reported(1, 9)],
      },
      {
        name: '(a) command skips a let function in the file, so dash still fails',
        code: 'let() { :; }\ncommand let n=1\n',
        languageOptions: POSIX,
        errors: [reported(2, 9)],
      },
      {
        name: '(a) builtin skips a let function in the file, and dash has no builtin',
        code: 'let() { :; }\nbuiltin let n=1\n',
        languageOptions: POSIX,
        errors: [reported(2, 9)],
      },
      {
        name: '(a) env skips a let function in the file, so dash still fails',
        code: 'let() { :; }\nenv let n=1\n',
        languageOptions: POSIX,
        errors: [reported(2, 5)],
      },
      {
        name: '(a) a direct call and a wrapped call in one file report only the wrapped one',
        code: 'let() { :; }\nlet n=1\ncommand let n=2\n',
        languageOptions: POSIX,
        errors: [reported(3, 9)],
      },
      {
        name: '(a) multibyte text before the word keeps the column in UTF-16 units',
        code: 'echo "🎉 日本 é"; let n=1\n',
        languageOptions: POSIX,
        errors: [reported(1, 17)],
      },
    ],
  });
});
