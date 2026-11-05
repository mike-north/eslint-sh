/**
 * `sh/require-tty-guard` fixtures, grouped by the acceptance criterion of
 * issue #157 each one proves (the case `name` starts with `AC<n>`).
 *
 * Every expected value is written by hand from the rule's specification and
 * the fixture text. Columns are 1-based UTF-16 code-unit offsets, and each
 * suggestion `output` is the fixture with the reported statement wrapped in
 * `if [ -t 0 ]; then … fi`.
 *
 * @see design/RULES.md — Hygiene rules, `require-tty-guard`
 * @see https://www.gnu.org/software/bash/manual/html_node/Bash-Builtins.html#index-read
 */
import { describe } from 'vitest';
import { requireTtyGuard } from '../src/rules/require-tty-guard.js';
import { runShellRuleTests } from './rule-tester.js';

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

/** One `unguardedInteractive` report that offers no suggestion. */
function withheld(command: string, line: number, column: number) {
  return {
    messageId: 'unguardedInteractive',
    data: { command },
    line,
    column,
    suggestions: [],
  };
}

describe('sh/require-tty-guard', () => {
  runShellRuleTests('require-tty-guard', requireTtyGuard, {
    valid: [
      // AC1: guarded by an `if` whose condition contains the test.
      { name: 'AC1: if [ -t 0 ]', code: 'if [ -t 0 ]; then read x; fi\n' },
      { name: 'AC1: if test -t 0', code: 'if test -t 0; then read x; fi\n' },
      { name: 'AC1: if [[ -t 0 ]]', code: 'if [[ -t 0 ]]; then read x; fi\n' },
      {
        name: 'AC1: test inside a larger condition',
        code: 'if [ -n "$A" ] && [ -t 0 ]; then read x; fi\n',
      },
      {
        name: 'AC1: nested deeper in the guarded body',
        code: 'if [ -t 0 ]; then\n  while true; do\n    read x\n  done\nfi\n',
      },
      {
        name: 'AC1: else branch of the if is also inside it',
        code: 'if [ -t 0 ]; then :; else read x; fi\n',
      },
      {
        name: 'AC1: select under a guard',
        code: 'if [ -t 0 ]; then select x in a b; do :; done; fi\n',
      },
      // AC1: guarded by an `&&` chain.
      { name: 'AC1: [ -t 0 ] && read', code: '[ -t 0 ] && read x\n' },
      { name: 'AC1: [[ -t 0 ]] && read', code: '[[ -t 0 ]] && read x\n' },
      { name: 'AC1: test -t 0 && block', code: 'test -t 0 && { read x; }\n' },
      { name: 'AC1: later in a longer && chain', code: '[ -t 0 ] && [ -n "$A" ] && read x\n' },
      // AC1: explicit stdin.
      { name: 'AC1: file redirect', code: 'read x < file\n' },
      { name: 'AC1: explicit 0<', code: 'read x 0< file\n' },
      { name: 'AC1: here-string', code: 'read x <<< "abc"\n' },
      { name: 'AC1: here-document', code: 'read x <<EOF\nabc\nEOF\n' },
      { name: 'AC1: piped into read', code: 'echo a | read x\n' },
      { name: 'AC1: loop whose input is redirected', code: 'while read x; do :; done < file\n' },
      { name: 'AC1: loop fed by a pipe', code: 'cat f | while read x; do :; done\n' },
      { name: 'AC1: stdin duplicated from another fd', code: 'read x <&3\n' },
      // AC2: only configured commands are checked.
      { name: 'AC2: other commands are ignored by default', code: 'confirm "ok?"\n' },
      {
        name: 'AC2: commands replaces the default list',
        code: 'read x\n',
        options: [{ commands: ['confirm'] }],
      },
      {
        name: 'AC2: configured command, guarded',
        code: '[ -t 0 ] && confirm\n',
        options: [{ commands: ['confirm'] }],
      },
      // AC3: -u from a non-zero fd.
      { name: 'AC3: read -u 3', code: 'read -u 3 x\n' },
      { name: 'AC3: read -u3', code: 'read -u3 x\n' },
      { name: 'AC3: clustered -ru 4', code: 'read -ru 4 x\n' },
      { name: 'AC3: -p and -u together', code: 'read -p "q: " -u 5 x\n' },
      { name: 'a coprocess body reads its own pipe', code: 'coproc read x\n' },
      { name: 'a read inside a coprocess block', code: 'coproc NAME { read x; }\n' },
      // Other non-reports.
      { name: 'a non-static command word is not matched', code: '"$cmd" x\n' },
      { name: 'the word read as an argument', code: 'echo read\n' },
    ],
    invalid: [
      {
        name: 'AC1: bare read',
        code: 'read x\n',
        errors: [unguarded('read', 1, 1, 'if [ -t 0 ]; then read x; fi\n')],
      },
      {
        name: 'AC1: bare select',
        code: 'select x in a b; do echo "$x"; done\n',
        errors: [
          unguarded('select', 1, 1, 'if [ -t 0 ]; then select x in a b; do echo "$x"; done; fi\n'),
        ],
      },
      {
        name: 'AC1: guard in an earlier statement is not dominance',
        code: '[ -t 0 ]\nread x\n',
        errors: [unguarded('read', 2, 1, '[ -t 0 ]\nif [ -t 0 ]; then read x; fi\n')],
      },
      {
        name: 'AC1: read in the condition of the guarding if is not guarded by it',
        code: 'if read x && [ -t 0 ]; then :; fi\n',
        errors: [
          {
            messageId: 'unguardedInteractive',
            data: { command: 'read' },
            line: 1,
            column: 4,
            suggestions: [],
          },
        ],
      },
      {
        name: 'AC1: test on the right of && does not guard the left',
        code: 'read x && [ -t 0 ]\n',
        errors: [
          {
            messageId: 'unguardedInteractive',
            data: { command: 'read' },
            line: 1,
            column: 1,
            suggestions: [],
          },
        ],
      },
      {
        name: 'AC1: || is not a guard',
        code: '[ -t 0 ] || read x\n',
        errors: [
          {
            messageId: 'unguardedInteractive',
            data: { command: 'read' },
            line: 1,
            column: 13,
            suggestions: [],
          },
        ],
      },
      {
        name: 'AC1: -t of another descriptor is not a stdin test',
        code: 'if [ -t 1 ]; then read x; fi\n',
        errors: [unguarded('read', 1, 19, 'if [ -t 1 ]; then if [ -t 0 ]; then read x; fi; fi\n')],
      },
      {
        name: 'a pipe test of stdin is not a guard: stdin is often an open pipe where the read hangs',
        code: 'if [ -p /dev/stdin ]; then read x; fi\n',
        errors: [
          unguarded('read', 1, 28, 'if [ -p /dev/stdin ]; then if [ -t 0 ]; then read x; fi; fi\n'),
        ],
      },
      {
        name: 'a negated pipe test of /dev/fd/0 is not a guard',
        code: 'if [ ! -p /dev/fd/0 ]; then read x; fi\n',
        errors: [
          unguarded(
            'read',
            1,
            29,
            'if [ ! -p /dev/fd/0 ]; then if [ -t 0 ]; then read x; fi; fi\n',
          ),
        ],
      },
      {
        name: 'AC1: read on the left of a pipe reads the terminal',
        code: 'read x | cat\n',
        errors: [unguarded('read', 1, 1, 'if [ -t 0 ]; then read x; fi | cat\n')],
      },
      {
        name: 'AC1: output redirection does not supply input',
        code: 'read x > out\n',
        errors: [unguarded('read', 1, 1, 'if [ -t 0 ]; then read x > out; fi\n')],
      },
      {
        name: 'AC1: input redirect of another descriptor does not supply stdin',
        code: 'read x 3< file\n',
        errors: [unguarded('read', 1, 1, 'if [ -t 0 ]; then read x 3< file; fi\n')],
      },
      {
        name: 'AC1: a guard in a calling function is not seen',
        code: 'ask() { read x; }\nif [ -t 0 ]; then ask; fi\n',
        errors: [
          unguarded(
            'read',
            1,
            9,
            'ask() { if [ -t 0 ]; then read x; fi; }\nif [ -t 0 ]; then ask; fi\n',
          ),
        ],
      },
      {
        name: 'AC1: multi-line select is wrapped on its own lines',
        code: 'select x in a b\ndo\n  echo "$x"\ndone\n',
        errors: [
          unguarded(
            'select',
            1,
            1,
            'if [ -t 0 ]; then\nselect x in a b\ndo\n  echo "$x"\ndone\nfi\n',
          ),
        ],
      },
      {
        // Found by the generator fuzzer (scripts/fuzz): a line break after `then`
        // started the pending here-document's body, so the result did not parse.
        name: 'a multi-line statement after an open here-document on its line is wrapped in place',
        code: "cat <<EOF; select x in 'a\nb'; do break; done\nbody\nEOF\n",
        errors: [
          unguarded(
            'select',
            1,
            12,
            "cat <<EOF; if [ -t 0 ]; then select x in 'a\nb'; do break; done; fi\nbody\nEOF\n",
          ),
        ],
      },
      {
        name: 'a multi-line statement that does not start its line is wrapped in place',
        code: ': ; select x in a b\ndo break; done\n',
        errors: [
          unguarded('select', 1, 5, ': ; if [ -t 0 ]; then select x in a b\ndo break; done; fi\n'),
        ],
      },
      {
        name: 'a statement ending in its own here-document keeps the terminator on its own line',
        code: 'cat <<A; read x 3<<B\na\nA\nb\nB\n',
        errors: [
          unguarded('read', 1, 10, 'cat <<A; if [ -t 0 ]; then read x 3<<B\na\nA\nb\nB\nfi\n'),
        ],
      },
      {
        name: 'a here-document on fd 3 with nothing after the opener keeps its suggestion',
        code: 'read x 3<<EOF\nbody\nEOF\n',
        errors: [unguarded('read', 1, 1, 'if [ -t 0 ]; then\nread x 3<<EOF\nbody\nEOF\nfi\n')],
      },
      {
        name: 'a bare `;` after the opener stays with the statement',
        code: 'read x 3<<EOF;\nbody\nEOF\n',
        errors: [unguarded('read', 1, 1, 'if [ -t 0 ]; then\nread x 3<<EOF;\nbody\nEOF\nfi\n')],
      },
      {
        name: 'a further redirection after the opener belongs to the statement',
        code: 'read x 3<<EOF 4<f\nbody\nEOF\n',
        errors: [unguarded('read', 1, 1, 'if [ -t 0 ]; then\nread x 3<<EOF 4<f\nbody\nEOF\nfi\n')],
      },
      {
        // #294: the range of the `read` runs to the terminator, so wrapping it
        // put `echo hi` inside the guard, where it no longer ran without a terminal.
        name: 'a command after `;` on the opener line withholds the suggestion',
        code: 'read x 3<<EOF; echo hi\nbody\nEOF\n',
        errors: [withheld('read', 1, 1)],
      },
      {
        name: 'a backgrounded command after the opener withholds the suggestion',
        code: 'read x 3<<EOF; echo hi &\nbody\nEOF\n',
        errors: [withheld('read', 1, 1)],
      },
      {
        name: 'a comment after the opener withholds the suggestion',
        code: 'read x 3<<EOF # note\nbody\nEOF\n',
        errors: [withheld('read', 1, 1)],
      },
      {
        name: 'a command after `&&` on the opener line is reported without a suggestion',
        code: 'read x 3<<EOF && echo hi\nbody\nEOF\n',
        errors: [withheld('read', 1, 1)],
      },
      {
        name: 'a backgrounded read before another command is reported without a suggestion',
        code: 'read x 3<<EOF & echo hi\nbody\nEOF\n',
        errors: [withheld('read', 1, 1)],
      },
      {
        name: 'a command before the opener keeps the suggestion',
        code: 'echo a; read x 3<<EOF\nbody\nEOF\n',
        errors: [
          unguarded('read', 1, 9, 'echo a; if [ -t 0 ]; then read x 3<<EOF\nbody\nEOF\nfi\n'),
        ],
      },
      {
        name: 'a background statement gets a report but no suggestion',
        code: 'read x &\n',
        errors: [
          {
            messageId: 'unguardedInteractive',
            data: { command: 'read' },
            line: 1,
            column: 1,
            suggestions: [],
          },
        ],
      },
      {
        name: 'a while condition is reported without a suggestion',
        code: 'while read x; do echo $x; done\n',
        errors: [
          {
            messageId: 'unguardedInteractive',
            data: { command: 'read' },
            line: 1,
            column: 7,
            suggestions: [],
          },
        ],
      },
      {
        name: 'an until condition is reported without a suggestion',
        code: 'until read x; do :; done\n',
        errors: [
          {
            messageId: 'unguardedInteractive',
            data: { command: 'read' },
            line: 1,
            column: 7,
            suggestions: [],
          },
        ],
      },
      {
        name: 'an if condition is reported without a suggestion',
        code: 'if read x; then :; fi\n',
        errors: [
          {
            messageId: 'unguardedInteractive',
            data: { command: 'read' },
            line: 1,
            column: 4,
            suggestions: [],
          },
        ],
      },
      {
        name: 'an elif condition is reported without a suggestion',
        code: 'if false; then :; elif read x; then :; fi\n',
        errors: [
          {
            messageId: 'unguardedInteractive',
            data: { command: 'read' },
            line: 1,
            column: 24,
            suggestions: [],
          },
        ],
      },
      {
        name: 'the left operand of || is reported without a suggestion',
        code: 'read x || exit 1\n',
        errors: [
          {
            messageId: 'unguardedInteractive',
            data: { command: 'read' },
            line: 1,
            column: 1,
            suggestions: [],
          },
        ],
      },
      {
        name: 'the right operand of || is reported without a suggestion',
        code: 'false || read x\n',
        errors: [
          {
            messageId: 'unguardedInteractive',
            data: { command: 'read' },
            line: 1,
            column: 10,
            suggestions: [],
          },
        ],
      },
      {
        name: 'the left operand of && is reported without a suggestion',
        code: 'read x && echo ok\n',
        errors: [
          {
            messageId: 'unguardedInteractive',
            data: { command: 'read' },
            line: 1,
            column: 1,
            suggestions: [],
          },
        ],
      },
      {
        name: 'the right operand of && is reported without a suggestion',
        code: 'true && read x\n',
        errors: [
          {
            messageId: 'unguardedInteractive',
            data: { command: 'read' },
            line: 1,
            column: 9,
            suggestions: [],
          },
        ],
      },
      // AC2: configured commands.
      {
        name: 'AC2: a configured command is checked',
        code: 'confirm "ok?"\n',
        options: [{ commands: ['confirm'] }],
        errors: [unguarded('confirm', 1, 1, 'if [ -t 0 ]; then confirm "ok?"; fi\n')],
      },
      {
        name: 'AC2: select is not checked once commands omits it',
        code: 'read x\nselect y in a; do :; done\n',
        options: [{ commands: ['read'] }],
        errors: [
          unguarded('read', 1, 1, 'if [ -t 0 ]; then read x; fi\nselect y in a; do :; done\n'),
        ],
      },
      // AC3: -p still needs the guard; -u 0 is stdin.
      {
        name: 'AC3: read -p still needs the guard',
        code: 'read -p "Name: " name\n',
        errors: [unguarded('read', 1, 1, 'if [ -t 0 ]; then read -p "Name: " name; fi\n')],
      },
      {
        name: 'AC3: clustered -rp with a prompt',
        code: 'read -rp "Name: " name\n',
        errors: [unguarded('read', 1, 1, 'if [ -t 0 ]; then read -rp "Name: " name; fi\n')],
      },
      {
        name: 'AC3: -u 0 is stdin',
        code: 'read -u 0 x\n',
        errors: [unguarded('read', 1, 1, 'if [ -t 0 ]; then read -u 0 x; fi\n')],
      },
      {
        name: 'AC3: the prompt text -u is not an option',
        code: 'read -p "-u 3" x\n',
        errors: [unguarded('read', 1, 1, 'if [ -t 0 ]; then read -p "-u 3" x; fi\n')],
      },
      // AC4 with multibyte text: ranges are UTF-16 code units.
      {
        name: 'AC4: emoji before the statement',
        code: 'echo "🎉🎉"; read x\n',
        errors: [unguarded('read', 1, 14, 'echo "🎉🎉"; if [ -t 0 ]; then read x; fi\n')],
      },
      {
        name: 'AC4: CJK prompt',
        code: 'read -p "名前を入力: " name\necho "$name"\n',
        errors: [
          unguarded(
            'read',
            1,
            1,
            'if [ -t 0 ]; then read -p "名前を入力: " name; fi\necho "$name"\n',
          ),
        ],
      },
      {
        name: 'AC4: combining marks in the prompt and a following statement',
        code: 'read -p "résumé: " v; echo "é"\n',
        errors: [unguarded('read', 1, 1, 'if [ -t 0 ]; then read -p "résumé: " v; fi; echo "é"\n')],
      },
    ],
  });
});
