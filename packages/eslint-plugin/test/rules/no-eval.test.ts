/**
 * `sh/no-eval` (issue #92): every `eval` reports, including one reached
 * through a transparent wrapper, and `source` / `.` report when their path
 * word is not static. The rule offers no fix and no suggestion.
 *
 * Each case is named after the acceptance criterion it proves. Expected
 * report positions are counted by hand from the fixture text (1-based
 * columns, `endColumn` exclusive): `eval` reports the whole command, and a
 * dynamic `source` reports its path word.
 *
 * @see https://www.gnu.org/software/bash/manual/bash.html#Bourne-Shell-Builtins — `eval`, `.`
 * @see https://www.gnu.org/software/bash/manual/bash.html#Bash-Builtins — `builtin`, `source`
 * @see https://pubs.opengroup.org/onlinepubs/9699919799/utilities/V3_chap02.html#tag_18_19 — POSIX special built-ins (`eval`, `dot`)
 * @see https://eslint.org/docs/latest/integrate/nodejs-api#ruletester
 */
import { describe, expect, it } from 'vitest';
import { noEval } from '../../src/rules/no-eval.js';
import { verifyShell } from '../helpers.js';
import { runShellRuleTests } from '../rule-tester.js';

describe('sh/no-eval', () => {
  runShellRuleTests('no-eval', noEval, {
    valid: [
      {
        name: 'criterion 2: source of a static path behind command is clean',
        code: 'command source ./static.sh\n',
      },
      {
        name: 'criterion 3: source of a relative literal path is clean',
        code: 'source ./lib.sh\n',
      },
      {
        name: 'criterion 3: . of a quoted literal absolute path is clean',
        code: '. "/etc/profile"\n',
      },
      {
        name: 'criterion 3: only the path word decides; extra arguments are positional parameters',
        code: 'source ./lib.sh "$1"\n',
      },
      {
        name: 'criterion 3: a bare source with no path word does not report',
        code: 'source\n',
      },
      {
        name: 'criterion 5: eval as a non-argv0 argument does not report',
        code: 'echo eval\n',
      },
      {
        name: 'criterion 5: eval inside a comment does not report',
        code: '# eval "$cmd"\necho ok\n',
      },
      {
        name: 'criterion 5: a path containing "source" is not the source command',
        code: 'cat source "$f"\n',
      },
      {
        name: 'criterion 2: command -v eval only looks eval up; it never runs it',
        code: 'command -v eval\n',
      },
      {
        name: 'criterion 2 (out of scope): a dynamic argv0 belongs to no-dynamic-invocation',
        code: 'cmd=eval\n"$cmd" "echo hi"\n',
      },
      {
        name: 'non-goal: bash -c with an embedded command string is not reported here',
        code: 'bash -c "$x"\n',
      },
    ],
    invalid: [
      {
        name: 'criterion 1: command source of a dynamic path reports the path word',
        code: 'command source "$p"\n',
        errors: [
          {
            messageId: 'dynamicSource',
            data: { command: 'source' },
            line: 1,
            column: 16,
            endLine: 1,
            endColumn: 20,
          },
        ],
      },
      {
        name: 'criterion 1: builtin . of a dynamic path reports the path word',
        code: 'builtin . "$p"\n',
        errors: [
          {
            messageId: 'dynamicSource',
            data: { command: '.' },
            line: 1,
            column: 11,
            endLine: 1,
            endColumn: 15,
          },
        ],
      },
      {
        name: 'criterion 1: eval of a literal string reports',
        code: 'eval "echo hi"\n',
        errors: [{ messageId: 'noEval', line: 1, column: 1, endLine: 1, endColumn: 15 }],
      },
      {
        name: 'criterion 1: eval of an expansion reports',
        code: 'eval "$cmd"\n',
        errors: [{ messageId: 'noEval', line: 1, column: 1, endLine: 1, endColumn: 12 }],
      },
      {
        name: 'criterion 1: eval with no arguments reports',
        code: 'eval\n',
        errors: [{ messageId: 'noEval', line: 1, column: 1, endLine: 1, endColumn: 5 }],
      },
      {
        name: 'criterion 1: a quoted eval command word is still eval',
        code: '"eval" ls\n',
        errors: [{ messageId: 'noEval', line: 1, column: 1, endLine: 1, endColumn: 10 }],
      },
      {
        name: 'criterion 1: eval inside a command substitution reports',
        code: 'x=$(eval ls)\n',
        errors: [{ messageId: 'noEval', line: 1, column: 5, endLine: 1, endColumn: 12 }],
      },
      {
        name: 'criterion 2: eval behind command reports',
        code: 'command eval "$x"\n',
        errors: [{ messageId: 'noEval', line: 1, column: 1, endLine: 1, endColumn: 18 }],
      },
      {
        name: 'criterion 2: eval behind builtin reports',
        code: 'builtin eval "$x"\n',
        errors: [{ messageId: 'noEval', line: 1, column: 1, endLine: 1, endColumn: 18 }],
      },
      {
        name: 'criterion 2: eval behind exec reports',
        code: 'exec eval "$x"\n',
        errors: [{ messageId: 'noEval', line: 1, column: 1, endLine: 1, endColumn: 15 }],
      },
      {
        name: 'criterion 2: eval behind a chain of wrappers reports once',
        code: 'builtin command eval "$x"\n',
        errors: [{ messageId: 'noEval', line: 1, column: 1, endLine: 1, endColumn: 26 }],
      },
      {
        name: 'criterion 3: source of a path built from a parameter reports the path word',
        code: 'source "$DIR/lib.sh"\n',
        errors: [
          {
            messageId: 'dynamicSource',
            data: { command: 'source' },
            line: 1,
            column: 8,
            endLine: 1,
            endColumn: 21,
          },
        ],
      },
      {
        name: 'criterion 3: . of a command substitution reports the path word',
        code: '. $(pick)\n',
        errors: [
          {
            messageId: 'dynamicSource',
            data: { command: '.' },
            line: 1,
            column: 3,
            endLine: 1,
            endColumn: 10,
          },
        ],
      },
      {
        name: 'criterion 3: a tilde path depends on $HOME, so it is not static',
        code: 'source ~/lib.sh\n',
        errors: [{ messageId: 'dynamicSource', data: { command: 'source' }, line: 1, column: 8 }],
      },
      {
        name: 'criterion 3: a glob path is not static',
        code: '. ./lib/*.sh\n',
        errors: [{ messageId: 'dynamicSource', data: { command: '.' }, line: 1, column: 3 }],
      },
      {
        name: 'criteria 1 and 3: each offending line in a file reports independently',
        code: 'source ./ok.sh\neval "$a"\nsource "$b"\n',
        errors: [
          { messageId: 'noEval', line: 2, column: 1 },
          { messageId: 'dynamicSource', line: 3, column: 8 },
        ],
      },
    ],
  });
});

describe('sh/no-eval through the plugin (criteria 1 and 4)', () => {
  const lint = (code: string) => verifyShell(code, { rules: { 'sh/no-eval': 'error' } });

  it('criterion 1: the eval message explains that eval’d code cannot be statically reviewed', () => {
    const messages = lint('eval "echo hi"\n');
    expect(messages).toHaveLength(1);
    const [message] = messages;
    expect(message.ruleId).toBe('sh/no-eval');
    expect(message.message).toBe(
      '`eval` runs text as shell code at run time, so the code it executes cannot be statically reviewed. Write the commands directly instead.',
    );
  });

  it('criterion 3: the dynamic-source message names the command that was used', () => {
    const messages = lint('. "$f"\n');
    expect(messages).toHaveLength(1);
    const [message] = messages;
    expect(message.message).toBe(
      '`.` loads a path that is not a static literal, so the code it runs cannot be statically reviewed. Use a literal path instead.',
    );
  });

  it('criterion 4: the rule is neither fixable nor offers suggestions', () => {
    expect(noEval.meta?.fixable).toBeUndefined();
    expect(noEval.meta?.hasSuggestions).toBeUndefined();
    const messages = lint('eval "$x"\nsource "$y"\n');
    expect(messages).toHaveLength(2);
    for (const message of messages) {
      expect(message.fix).toBeUndefined();
      expect(message.suggestions).toBeUndefined();
    }
  });
});
