/**
 * `sh/no-unchecked-cd` (issue #156): a `cd`, `pushd` or `popd` whose failure
 * is unobserved reports; checked forms and files running under `set -e` are
 * clean. Each case is named after the acceptance criterion it proves.
 *
 * Expected columns are counted by hand from the fixture text (1-based,
 * UTF-16 code units, `endColumn` exclusive); the report spans the command,
 * not its redirections. Suggestion `output` is the fixture with ` || exit`
 * placed directly after the statement.
 *
 * @see https://www.gnu.org/software/bash/manual/bash.html#Bourne-Shell-Builtins — `cd`
 * @see https://www.gnu.org/software/bash/manual/bash.html#Directory-Stack-Builtins — `pushd`, `popd`
 * @see https://eslint.org/docs/latest/integrate/nodejs-api#ruletester
 */
import { describe } from 'vitest';
import { noUncheckedCd } from '../../src/rules/no-unchecked-cd.js';
import { runShellRuleTests } from '../rule-tester.js';

/** An invalid case with a suggestion appending ` || exit`. */
function withSuggestion(
  name: string,
  code: string,
  output: string,
  command: string,
  loc: { line: number; column: number; endLine: number; endColumn: number },
  options: [{ ignoreWhenErrexit?: boolean }] | [] = [],
) {
  return {
    name,
    code,
    ...(options.length > 0 ? { options } : {}),
    errors: [
      {
        messageId: 'uncheckedCd' as const,
        data: { command },
        ...loc,
        suggestions: [{ messageId: 'appendExit' as const, data: { command }, output }],
      },
    ],
  };
}

describe('sh/no-unchecked-cd', () => {
  runShellRuleTests('no-unchecked-cd', noUncheckedCd, {
    valid: [
      { name: 'criterion 1: left side of && is checked', code: 'cd /tmp && ls\n' },
      { name: 'criterion 1: left side of || is checked', code: 'cd /tmp || echo no\n' },
      { name: 'criterion 1: cd x || exit is checked', code: 'cd /tmp || exit 1\n' },
      { name: 'criterion 1: cd x || return is checked', code: 'f() { cd /tmp || return; }\n' },
      { name: 'criterion 1: if condition is checked', code: 'if cd /tmp; then ls; fi\n' },
      {
        name: 'criterion 1: negated if condition is checked',
        code: 'if ! cd /tmp; then exit; fi\n',
      },
      {
        name: 'criterion 1: elif condition is checked',
        code: 'if false; then :; elif cd /tmp; then ls; fi\n',
      },
      { name: 'criterion 1: while condition is checked', code: 'while cd /tmp; do break; done\n' },
      {
        name: 'criterion 1: until condition is checked',
        code: 'until cd /tmp; do sleep 1; done\n',
      },
      { name: 'criterion 1: pushd is checked by ||', code: 'pushd /tmp || exit\n' },
      { name: 'criterion 1: popd is checked by ||', code: 'popd || exit\n' },
      {
        name: 'criterion 1: right side of a checked list is checked',
        code: 'true && cd /tmp || exit\n',
      },
      {
        name: 'criterion 1: last command of a checked group is checked',
        code: '{ echo hi; cd /tmp; } || exit\n',
      },
      {
        name: 'criterion 1: builtin-wrapped cd is checked by ||',
        code: 'builtin cd /tmp || exit\n',
      },
      { name: 'criterion 1: a command that merely mentions cd is not cd', code: 'echo cd\n' },
      { name: 'criterion 1: a dynamic command word is not cd', code: '"$cmd" /tmp\n' },
      {
        name: 'criterion 2: set -e in the prologue makes a bare cd clean',
        code: '#!/bin/bash\nset -euo pipefail\ncd /tmp\n',
      },
      { name: 'criterion 2: set -e alone is enough', code: 'set -e\ncd /tmp\nls\n' },
      {
        name: 'criterion 3: a subshell cd checked inside the subshell is clean',
        code: '( cd /tmp || exit; make )\n',
        options: [{ ignoreWhenErrexit: false }],
      },
      {
        name: 'criterion 3: a subshell whose cd is its last command and is checked is clean',
        code: '( cd /tmp ) || exit\n',
      },
    ],
    invalid: [
      withSuggestion(
        'criterion 1: a bare cd reports',
        'cd /tmp\nls\n',
        'cd /tmp || exit\nls\n',
        'cd',
        { line: 1, column: 1, endLine: 1, endColumn: 8 },
      ),
      withSuggestion(
        'criterion 1: a bare pushd reports',
        'pushd /tmp\n',
        'pushd /tmp || exit\n',
        'pushd',
        { line: 1, column: 1, endLine: 1, endColumn: 11 },
      ),
      withSuggestion('criterion 1: a bare popd reports', 'popd\n', 'popd || exit\n', 'popd', {
        line: 1,
        column: 1,
        endLine: 1,
        endColumn: 5,
      }),
      withSuggestion(
        'criterion 1: builtin cd reports as cd',
        'builtin cd /tmp\n',
        'builtin cd /tmp || exit\n',
        'cd',
        { line: 1, column: 1, endLine: 1, endColumn: 16 },
      ),
      withSuggestion(
        'criterion 1: cd in a function body reports',
        'f() {\n  cd /tmp\n  ls\n}\n',
        'f() {\n  cd /tmp || exit\n  ls\n}\n',
        'cd',
        { line: 2, column: 3, endLine: 2, endColumn: 10 },
      ),
      withSuggestion(
        'criterion 1: cd in an if body (not its condition) reports',
        'if true; then cd /tmp; fi\n',
        'if true; then cd /tmp || exit; fi\n',
        'cd',
        { line: 1, column: 15, endLine: 1, endColumn: 22 },
      ),
      withSuggestion(
        'criterion 1: cd before the last command of an if condition reports',
        'if cd /tmp; true; then :; fi\n',
        'if cd /tmp || exit; true; then :; fi\n',
        'cd',
        { line: 1, column: 4, endLine: 1, endColumn: 11 },
      ),
      withSuggestion(
        'criterion 1: the suggestion goes after redirections and before a trailing comment',
        'cd /tmp 2>/dev/null # enter\n',
        'cd /tmp 2>/dev/null || exit # enter\n',
        'cd',
        { line: 1, column: 1, endLine: 1, endColumn: 8 },
      ),
      withSuggestion(
        'criterion 1: the suggestion goes before the statement separator',
        'cd /tmp; ls\n',
        'cd /tmp || exit; ls\n',
        'cd',
        { line: 1, column: 1, endLine: 1, endColumn: 8 },
      ),
      withSuggestion(
        'criterion 2: ignoreWhenErrexit false reports under set -e',
        'set -e\ncd /tmp\n',
        'set -e\ncd /tmp || exit\n',
        'cd',
        { line: 2, column: 1, endLine: 2, endColumn: 8 },
        [{ ignoreWhenErrexit: false }],
      ),
      withSuggestion(
        'criterion 2: set -e outside the prologue window does not count',
        'echo 1\necho 2\necho 3\necho 4\necho 5\nset -e\ncd /tmp\n',
        'echo 1\necho 2\necho 3\necho 4\necho 5\nset -e\ncd /tmp || exit\n',
        'cd',
        { line: 7, column: 1, endLine: 7, endColumn: 8 },
      ),
      withSuggestion(
        'criterion 2: set +e after set -e leaves errexit off',
        'set -e\nset +e\ncd /tmp\n',
        'set -e\nset +e\ncd /tmp || exit\n',
        'cd',
        { line: 3, column: 1, endLine: 3, endColumn: 8 },
      ),
      withSuggestion(
        'criterion 2: set -u alone does not enable errexit',
        'set -u\ncd /tmp\n',
        'set -u\ncd /tmp || exit\n',
        'cd',
        { line: 2, column: 1, endLine: 2, endColumn: 8 },
      ),
      withSuggestion(
        'criterion 3: cd inside a subshell still reports',
        '( cd /tmp; make )\n',
        '( cd /tmp || exit; make )\n',
        'cd',
        { line: 1, column: 3, endLine: 1, endColumn: 10 },
      ),
      withSuggestion(
        'criterion 3: cd inside a subshell reports even under set -e when ignoreWhenErrexit is false',
        'set -e\n( cd /tmp; make )\n',
        'set -e\n( cd /tmp || exit; make )\n',
        'cd',
        { line: 2, column: 3, endLine: 2, endColumn: 10 },
        [{ ignoreWhenErrexit: false }],
      ),
      withSuggestion(
        'criterion 4: multibyte (emoji, CJK, combining mark) text before and inside the command counts UTF-16 columns',
        // Columns: `echo ` is 1-5, the emoji is a surrogate pair at 6-7, 你好 is 9-10, `cd` starts at 13;
        // the command is 16 code units long ("e" + U+0301 is two, 日本 two, the emoji two).
        'echo 🎉 你好; cd "/tmp/e\u0301日本🎉"\n',
        'echo 🎉 你好; cd "/tmp/e\u0301日本🎉" || exit\n',
        'cd',
        { line: 1, column: 13, endLine: 1, endColumn: 29 },
      ),
      {
        name: 'criterion 4: no suggestion when cd is the right side of && (appending would widen the list)',
        code: 'true && cd /tmp\n',
        errors: [
          {
            messageId: 'uncheckedCd',
            data: { command: 'cd' },
            line: 1,
            column: 9,
            endLine: 1,
            endColumn: 16,
            suggestions: [],
          },
        ],
      },
      {
        name: 'criterion 4: no suggestion for a pipeline stage',
        code: 'cd /tmp | cat\n',
        errors: [
          {
            messageId: 'uncheckedCd',
            data: { command: 'cd' },
            line: 1,
            column: 1,
            endLine: 1,
            endColumn: 8,
            suggestions: [],
          },
        ],
      },
      {
        name: 'criterion 4: no suggestion for a negated cd',
        code: '! cd /tmp\n',
        errors: [
          {
            messageId: 'uncheckedCd',
            data: { command: 'cd' },
            line: 1,
            column: 3,
            endLine: 1,
            endColumn: 10,
            suggestions: [],
          },
        ],
      },
      {
        name: 'criterion 4: no suggestion for a background cd',
        code: 'cd /tmp &\n',
        errors: [
          {
            messageId: 'uncheckedCd',
            data: { command: 'cd' },
            line: 1,
            column: 1,
            endLine: 1,
            endColumn: 8,
            suggestions: [],
          },
        ],
      },
      {
        name: 'criterion 4: no suggestion when a here-document follows the statement',
        code: 'cd /tmp <<EOF\nbody\nEOF\n',
        errors: [
          {
            messageId: 'uncheckedCd',
            data: { command: 'cd' },
            line: 1,
            column: 1,
            endLine: 1,
            endColumn: 8,
            suggestions: [],
          },
        ],
      },
    ],
  });
});
