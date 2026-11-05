/**
 * `sh/compat/no-source` fixtures in the compat discipline of design/RULES.md:
 * (a) `source` under POSIX sh reports, (b) under a target that has it (every
 * Bash, mksh and zsh) is clean, (c) `.`, the suggested alternative, is clean.
 * Expected values are written by hand. What dash actually does with these
 * fixtures, including the suggestion's output, is
 * `posix-gates-real-shell.test.ts`.
 *
 * @see https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html — section 2.9.1.4
 * @see https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html#dot
 * @see ../../../../design/POSIX-PORTABLE-SCOPE.md
 */
import { describe } from 'vitest';
import { noSource } from '../../src/rules/compat/no-source.js';
import { runShellRuleTests } from '../rule-tester.js';

const POSIX = { dialect: 'posix' } as const;

/**
 * One report on the `source` word, six columns wide, at `line:column`, whose
 * suggestion writes `output`, or no suggestion when `output` is omitted.
 */
function reported(line: number, column: number, output?: string) {
  return {
    messageId: 'source',
    data: { target: 'POSIX sh' },
    line,
    column,
    endLine: line,
    endColumn: column + 6,
    suggestions: output === undefined ? [] : [{ messageId: 'useDot', output }],
  };
}

describe('sh/compat/no-source', () => {
  runShellRuleTests('compat/no-source', noSource, {
    valid: [
      { name: '(b) bash with no shellVersion', code: 'source ./lib.sh\n' },
      {
        name: '(b) every bash has it, so bash 3.2 is clean',
        code: 'source ./lib.sh\n',
        languageOptions: { dialect: 'bash', shellVersion: '3.2' },
      },
      { name: '(b) bats', code: 'source ./lib.sh\n', languageOptions: { dialect: 'bats' } },
      { name: '(b) mksh', code: 'source ./lib.sh\n', languageOptions: { dialect: 'mksh' } },
      { name: '(b) zsh', code: 'source ./lib.sh\n', languageOptions: { dialect: 'zsh' } },
      { name: '(c) the dot special built-in', code: '. ./lib.sh\n', languageOptions: POSIX },
      {
        name: 'a function of that name in the file runs instead',
        code: 'source() { . "$@"; }\nsource ./lib.sh\n',
        languageOptions: POSIX,
      },
      {
        name: 'the exemption ignores execution order: this call fails on dash and stays silent',
        code: 'source ./lib.sh\nsource() { . "$@"; }\n',
        languageOptions: POSIX,
      },
      {
        name: 'a wrapper that only asks about the name runs nothing, with or without the function',
        code: 'source() { . "$@"; }\ncommand -v source\n',
        languageOptions: POSIX,
      },
      { name: 'an argument, not a command', code: 'echo source\n', languageOptions: POSIX },
      {
        name: 'a branch only bash enters, as in oh-my-bash uninstall.sh',
        code: 'if [ -n "${BASH_VERSION-}" ]; then\n  source ~/.bashrc\nfi\n',
        languageOptions: POSIX,
      },
      { name: 'a variable of that name', code: 'source=1\n', languageOptions: POSIX },
      {
        name: 'command -v asks about the word without running it',
        code: 'command -v source\n',
        languageOptions: POSIX,
      },
    ],
    invalid: [
      {
        name: '(a) a relative path, as in the issue',
        code: 'source ./lib.sh\n',
        languageOptions: POSIX,
        errors: [reported(1, 1, '. ./lib.sh\n')],
      },
      {
        name: '(a) a shellVersion does not make it available',
        code: 'source ./lib.sh\n',
        languageOptions: { dialect: 'posix', shellVersion: '5.2' },
        errors: [reported(1, 1, '. ./lib.sh\n')],
      },
      {
        name: '(a) a single-quoted absolute path',
        code: "source '/etc/profile'\n",
        languageOptions: POSIX,
        errors: [reported(1, 1, ". '/etc/profile'\n")],
      },
      {
        name: '(a) a slash in double quotes after an expansion',
        code: 'source "$DIR/lib.sh"\n',
        languageOptions: POSIX,
        errors: [reported(1, 1, '. "$DIR/lib.sh"\n')],
      },
      {
        name: '(a) a slash after a command substitution',
        code: 'source "$(dirname "$0")"/lib.sh\n',
        languageOptions: POSIX,
        errors: [reported(1, 1, '. "$(dirname "$0")"/lib.sh\n')],
      },
      {
        name: '(a) a name with no slash gets no suggestion: dot would search PATH',
        code: 'source lib.sh\n',
        languageOptions: POSIX,
        errors: [reported(1, 1)],
      },
      {
        name: '(a) an expansion that may hold no slash gets no suggestion',
        code: 'source "$LIB"\n',
        languageOptions: POSIX,
        errors: [reported(1, 1)],
      },
      {
        name: '(a) a slash only inside an expansion is not a literal slash',
        code: 'source "${LIB%/*}"\n',
        languageOptions: POSIX,
        errors: [reported(1, 1)],
      },
      {
        name: '(a) operands after the file get no suggestion: dash ignores them on dot',
        code: 'source ./lib.sh a b\n',
        languageOptions: POSIX,
        errors: [reported(1, 1)],
      },
      {
        name: '(a) a leading assignment gets no suggestion: it persists after dot',
        code: 'FOO=1 source ./lib.sh\n',
        languageOptions: POSIX,
        errors: [reported(1, 7)],
      },
      {
        name: '(a) through the command wrapper gets the report and no suggestion',
        code: 'command source ./lib.sh\n',
        languageOptions: POSIX,
        errors: [reported(1, 9)],
      },
      {
        name: '(a) command skips a source function in the file, so dash still fails',
        code: 'source() { . "$@"; }\ncommand source ./lib.sh\n',
        languageOptions: POSIX,
        errors: [reported(2, 9)],
      },
      {
        name: '(a) builtin skips a source function in the file, and dash has no builtin',
        code: 'source() { . "$@"; }\nbuiltin source ./lib.sh\n',
        languageOptions: POSIX,
        errors: [reported(2, 9)],
      },
      {
        name: '(a) a direct call and a wrapped call in one file report only the wrapped one',
        code: 'source() { . "$@"; }\nsource ./a.sh\ncommand source ./b.sh\n',
        languageOptions: POSIX,
        errors: [reported(3, 9)],
      },
      {
        name: '(a) inside a function body',
        code: 'f() {\n  source ./lib.sh\n}\n',
        languageOptions: POSIX,
        errors: [reported(2, 3, 'f() {\n  . ./lib.sh\n}\n')],
      },
      {
        name: '(a) multibyte text before the word keeps the column and the edit right',
        code: 'echo "🎉 日本 é"; source ./lib.sh\n',
        languageOptions: POSIX,
        errors: [reported(1, 17, 'echo "🎉 日本 é"; . ./lib.sh\n')],
      },
    ],
  });
});
