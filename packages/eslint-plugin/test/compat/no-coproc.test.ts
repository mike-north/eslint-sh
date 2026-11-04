/**
 * `sh/compat/no-coproc` fixtures in the compat discipline of design/RULES.md:
 * (a) `coproc` under a target that lacks it reports, (b) under one that has it
 * (Bash 4.0, per Bash NEWS) is clean, (c) the suggested alternative (a named
 * pipe) is clean. Expected values are written by hand.
 */
import { describe } from 'vitest';
import { noCoproc } from '../../src/rules/compat/no-coproc.js';
import { runShellRuleTests } from '../rule-tester.js';

const BASH_3_2 = { dialect: 'bash', shellVersion: '3.2' } as const;

/** One report spanning `line:column`..`endLine:endColumn`. */
function reported(
  target: string,
  line: number,
  column: number,
  endLine: number,
  endColumn: number,
) {
  return {
    messageId: 'coproc',
    data: { required: 'bash 4.0 or newer', target },
    line,
    column,
    endLine,
    endColumn,
  };
}

const NAMED_PIPE = 'mkfifo /tmp/p\ncat < /tmp/p &\n';

describe('sh/compat/no-coproc', () => {
  runShellRuleTests('compat/no-coproc', noCoproc, {
    valid: [
      { name: '(b) bash 4.0', code: 'coproc cat\n', languageOptions: { shellVersion: '4.0' } },
      {
        name: '(b) bash 5.2',
        code: 'coproc foo { cat; }\n',
        languageOptions: { shellVersion: '5.2' },
      },
      { name: '(b) shellVersion unset', code: 'coproc cat\n' },
      { name: '(c) named pipe at bash 3.2', code: NAMED_PIPE, languageOptions: BASH_3_2 },
      {
        name: '(c) named pipe under posix',
        code: NAMED_PIPE,
        languageOptions: { dialect: 'posix' },
      },
      { name: 'the word as an argument', code: 'echo coproc\n', languageOptions: BASH_3_2 },
    ],
    invalid: [
      {
        name: '(a) simple coproc at bash 3.2',
        code: 'coproc cat\n',
        languageOptions: BASH_3_2,
        errors: [reported('bash 3.2', 1, 1, 1, 11)],
      },
      {
        name: '(a) named coproc with a brace group',
        code: 'coproc foo { cat; }\n',
        languageOptions: { shellVersion: '3' },
        errors: [reported('bash 3', 1, 1, 1, 20)],
      },
      {
        name: '(a) inside a function body',
        code: 'f() {\n  coproc cat\n}\n',
        languageOptions: BASH_3_2,
        errors: [reported('bash 3.2', 2, 3, 2, 13)],
      },
      {
        name: '(a) posix reads coproc as an ordinary command',
        code: 'coproc cat\n',
        languageOptions: { dialect: 'posix', shellVersion: '5.2' },
        errors: [reported('POSIX sh', 1, 1, 1, 11)],
      },
      {
        name: '(a) multibyte text before the clause keeps the column in UTF-16 units',
        code: 'echo "🎉 日本 é"; coproc cat\n',
        languageOptions: BASH_3_2,
        errors: [reported('bash 3.2', 1, 18, 1, 28)],
      },
    ],
  });
});
