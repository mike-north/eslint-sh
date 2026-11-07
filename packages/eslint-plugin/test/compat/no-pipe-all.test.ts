/**
 * `sh/compat/no-pipe-all` fixtures in the compat discipline of
 * design/RULES.md: (a) `|&` under a target that lacks it reports, (b) the same
 * under a target that has it is clean, (c) the suggested alternative
 * (`2>&1 |`) and every look-alike operator are clean. Expected values are
 * written by hand: the report is the `|&` operator, and the gate is Bash 4.0
 * (Bash NEWS for 4.0; proven by the `pipe-amp` probe).
 */
import { describe } from 'vitest';
import { noPipeAll } from '../../src/rules/compat/no-pipe-all.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', minBashVersion: '3.2' } as const;

/** One report on `line`, columns `column`..`endColumn`, with its suggestion's output. */
function reported(line: number, column: number, endColumn: number, output: string) {
  return {
    messageId: 'pipeAll',
    data: { required: 'bash 4.0 or newer', target: 'bash 3.2' },
    line,
    column,
    endLine: line,
    endColumn,
    suggestions: [{ messageId: 'useStderrRedirect', output }],
  };
}

describe('sh/compat/no-pipe-all', () => {
  runShellRuleTests('compat/no-pipe-all', noPipeAll, {
    valid: [
      { name: '(b) bash 4.0', code: 'a |& b\n', languageOptions: { minBashVersion: '4.0' } },
      { name: '(b) minBashVersion unset', code: 'a |& b\n' },
      { name: '(b) zsh is not gated', code: 'a |& b\n', languageOptions: { dialect: 'zsh' } },
      { name: '(c) the suggested spelling', code: 'a 2>&1 | b\n', languageOptions: BASH_3_2 },
      { name: 'a plain pipe', code: 'a | b\n', languageOptions: BASH_3_2 },
      { name: 'an or-list', code: 'a || b\n', languageOptions: BASH_3_2 },
      { name: 'an and-list', code: 'a && b\n', languageOptions: BASH_3_2 },
      { name: 'a background job then a command', code: 'a & b\n', languageOptions: BASH_3_2 },
      { name: 'a >& redirection', code: 'a >& log\n', languageOptions: BASH_3_2 },
      { name: '|& in double quotes', code: 'echo "a |& b"\n', languageOptions: BASH_3_2 },
      { name: '|& in single quotes', code: "echo 'a |& b'\n", languageOptions: BASH_3_2 },
      { name: '|& in a comment', code: 'a | b # not a |& b\n', languageOptions: BASH_3_2 },
    ],
    invalid: [
      {
        name: '(a) |& at bash 3.2',
        code: 'a |& b\n',
        languageOptions: BASH_3_2,
        errors: [reported(1, 3, 5, 'a 2>&1 | b\n')],
      },
      {
        name: '(a) |& with no space before it keeps 2>&1 apart from the command word',
        code: 'a|&b\n',
        languageOptions: BASH_3_2,
        errors: [reported(1, 2, 4, 'a 2>&1 |b\n')],
      },
      {
        name: '(a) 2>&1 goes after the left side redirections, as |& orders it',
        code: '{ echo e >&2; } 2>/dev/null |& cat\n',
        languageOptions: BASH_3_2,
        errors: [reported(1, 29, 31, '{ echo e >&2; } 2>/dev/null 2>&1 | cat\n')],
      },
      {
        name: '(a) a here-document on the left side keeps its body after the line',
        code: 'cat <<EOF |& grep x\nbody\nEOF\n',
        languageOptions: BASH_3_2,
        errors: [reported(1, 11, 13, 'cat <<EOF 2>&1 | grep x\nbody\nEOF\n')],
      },
      {
        name: '(a) each |& of a pipeline reports, and each suggestion edits its own',
        code: 'a |& b |& c\n',
        languageOptions: BASH_3_2,
        errors: [reported(1, 3, 5, 'a 2>&1 | b |& c\n'), reported(1, 8, 10, 'a |& b 2>&1 | c\n')],
      },
      {
        name: '(a) bats is gated as bash',
        code: 'a |& b\n',
        languageOptions: { dialect: 'bats', minBashVersion: '3.2' },
        errors: [reported(1, 3, 5, 'a 2>&1 | b\n')],
      },
      {
        name: '(a) multibyte text before the operator keeps the column in UTF-16 units',
        code: 'echo "🎉 日本" |& grep é\n',
        languageOptions: BASH_3_2,
        errors: [reported(1, 14, 16, 'echo "🎉 日本" 2>&1 | grep é\n')],
      },
    ],
  });
});
