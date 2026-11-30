/**
 * `sh/no-dynamic-invocation` (issue #95): every command whose effective
 * command cannot be statically determined reports `dynamicInvocation`, and a
 * command that runs a string of shell code (`bash -c …`) reports
 * `embeddedCommand`. The rule offers no fix and no suggestion.
 *
 * Each case is named after the acceptance criterion it proves. Expected
 * report positions are counted by hand from the fixture text (1-based
 * columns, `endColumn` exclusive). The rule reports the whole command that
 * cannot be enumerated: for a command nested in `$(…)` or `<(…)`, that is the
 * inner command, not the one whose argument contains it.
 *
 * @see https://www.gnu.org/software/bash/manual/bash.html#Simple-Command-Expansion — how argv[0] is found after expansion
 * @see https://www.gnu.org/software/bash/manual/bash.html#Invoking-Bash — `bash -c`, `-s`, and invocation options
 * @see https://pubs.opengroup.org/onlinepubs/9699919799/utilities/sh.html — POSIX `sh -c`
 * @see https://www.gnu.org/software/bash/manual/bash.html#Aliases — aliases are not expanded in non-interactive shells
 * @see https://www.gnu.org/software/bash/manual/bash.html#Bourne-Shell-Builtins — `exec`
 * @see https://www.sudo.ws/docs/man/sudo.man/ — `sudo -u user command`
 * @see https://eslint.org/docs/latest/integrate/nodejs-api#ruletester
 */
import { describe, expect, it } from 'vitest';
import { noDynamicInvocation } from '../../src/rules/no-dynamic-invocation.js';
import { verifyShell } from '../helpers.js';
import { runShellRuleTests } from '../rule-tester.js';

/** The options object for a dispatcher function named `dispatch`. */
const DISPATCH = [{ allowInFunctions: ['dispatch'] }];

/** Shared project fact that `with-retry` runs its command operand. */
const WITH_RETRY = { sh: { transparentWrappers: ['with-retry'] } };

describe('sh/no-dynamic-invocation', () => {
  runShellRuleTests('no-dynamic-invocation', noDynamicInvocation, {
    valid: [
      { name: 'criterion 1: a literal command word is clean', code: 'ls -la "$dir"\n' },
      { name: 'criterion 1: a quoted literal command word is clean', code: '"ls" -la\n' },
      {
        name: 'criterion 1: dynamic arguments do not make the command dynamic',
        code: 'grep "$pattern" "$@"\n',
      },
      {
        name: 'criterion 1: an assignment-only statement runs no command',
        code: 'FOO="$bar"\n',
      },
      {
        name: 'criterion 1: a literal command behind static wrappers is clean',
        code: 'nohup env FOO=1 sudo -u deploy timeout 10 ls\n',
      },
      {
        name: 'criterion 1: command -v only looks a name up; it never runs it',
        code: 'command -v "$tool"\n',
      },
      { name: 'criterion 2: time ls is transparent and clean', code: 'time ls\n' },
      {
        name: 'criterion 2: aliases need no special handling; an alias name is a literal command',
        code: "alias ll='ls -l'\nll\n",
      },
      {
        name: 'criterion 3: bash running a literal script path is clean',
        code: 'bash ./build.sh\n',
      },
      {
        name: 'criterion 3: shell options before a literal script path are skipped',
        code: 'bash -eu -o pipefail ./build.sh\n',
      },
      {
        name: 'criterion 3: bash -s reads commands from stdin; no command word is embedded',
        code: 'bash -s arg < ./build.sh\n',
      },
      { name: 'criterion 3: a bare shell invocation is clean', code: 'sh < ./build.sh\n' },
      {
        name: 'criterion 4: a dynamic invocation inside an allowed function is clean',
        code: 'dispatch() {\n  "$@"\n}\n',
        options: DISPATCH,
      },
      {
        name: 'criterion 4: the function keyword form is matched too',
        code: 'function dispatch {\n  "$1" "${@:2}"\n}\n',
        options: DISPATCH,
      },
      {
        name: 'criterion 4: any declared Zsh function name can match the allowlist',
        code: 'function first dispatch {\n  "$@"\n}\n',
        languageOptions: { dialect: 'zsh' },
        options: DISPATCH,
      },
      {
        name: 'criterion 4: a function nested inside an allowed function is inside it',
        code: 'dispatch() {\n  run() { "$c"; }\n  run\n}\n',
        options: DISPATCH,
      },
      {
        name: 'criterion 4: a dynamic command substitution inside an allowed function is clean',
        code: 'dispatch() {\n  out=$("$1")\n}\n',
        options: DISPATCH,
      },
      {
        name: 'criterion 5: an added wrapper is followed to its static command',
        code: 'with-retry curl https://example.com\n',
        settings: WITH_RETRY,
      },
      {
        name: 'criterion 5: an added wrapper chains with the default wrappers',
        code: 'with-retry sudo -u deploy curl x\n',
        settings: WITH_RETRY,
      },
      {
        name: 'criterion 5: adding a wrapper keeps the defaults (time is still transparent)',
        code: 'time ls\n',
        settings: WITH_RETRY,
      },
      {
        name: 'criterion 6: a static command nested in a command substitution is clean',
        code: 'echo "$(date)"\n',
      },
    ],
    invalid: [
      {
        name: 'criterion 4: an anonymous Zsh function does not match the allowlist',
        code: 'function {\n  "$@"\n}\n',
        languageOptions: { dialect: 'zsh' },
        options: DISPATCH,
        errors: [{ messageId: 'dynamicInvocation', line: 2, column: 3, endLine: 2, endColumn: 7 }],
      },
      {
        name: 'criterion 1: a quoted parameter expansion as the command word reports',
        code: '"$cmd" args\n',
        errors: [{ messageId: 'dynamicInvocation', line: 1, column: 1, endLine: 1, endColumn: 12 }],
      },
      {
        name: 'criterion 1: a braced parameter expansion as the command word reports',
        code: '${tool} x\n',
        errors: [{ messageId: 'dynamicInvocation', line: 1, column: 1, endLine: 1, endColumn: 10 }],
      },
      {
        name: 'criterion 1: a command substitution as the command word reports once',
        code: '$(pick-tool) x\n',
        errors: [{ messageId: 'dynamicInvocation', line: 1, column: 1, endLine: 1, endColumn: 15 }],
      },
      {
        name: 'criterion 1: an array splat as the command reports',
        code: '"${cmd[@]}"\n',
        errors: [{ messageId: 'dynamicInvocation', line: 1, column: 1, endLine: 1, endColumn: 12 }],
      },
      {
        name: 'criterion 1: a tilde command path depends on $HOME, so it is not static',
        code: '~/bin/tool x\n',
        errors: [{ messageId: 'dynamicInvocation', line: 1, column: 1, endLine: 1, endColumn: 13 }],
      },
      {
        name: 'criterion 1: a glob command path is not static',
        code: './bin/*.sh\n',
        errors: [{ messageId: 'dynamicInvocation', line: 1, column: 1 }],
      },
      {
        name: 'criterion 1: a brace-expanded command word is not static',
        code: '{rm,-rf,/x}\n',
        errors: [{ messageId: 'dynamicInvocation', line: 1, column: 1 }],
      },
      {
        name: 'criterion 1: an unrecognized wrapper flag makes the effective command unknown',
        code: 'sudo -D /tmp rm x\n',
        errors: [{ messageId: 'dynamicInvocation', line: 1, column: 1, endLine: 1, endColumn: 18 }],
      },
      {
        name: 'criterion 1 (non-goal: dataflow): a variable assigned a literal still reports',
        code: 'cmd=ls\n"$cmd"\n',
        errors: [{ messageId: 'dynamicInvocation', line: 2, column: 1, endLine: 2, endColumn: 7 }],
      },
      {
        name: 'criterion 1: a dynamic pipeline stage reports on that stage',
        code: 'ls | "$filter"\n',
        errors: [{ messageId: 'dynamicInvocation', line: 1, column: 6, endLine: 1, endColumn: 15 }],
      },
      {
        name: 'criterion 2: exec "$@" reports',
        code: 'exec "$@"\n',
        errors: [{ messageId: 'dynamicInvocation', line: 1, column: 1, endLine: 1, endColumn: 10 }],
      },
      {
        name: 'criterion 2: sudo is transparent, so sudo -u x "$prog" reports its dynamic target',
        code: 'sudo -u x "$prog"\n',
        errors: [{ messageId: 'dynamicInvocation', line: 1, column: 1, endLine: 1, endColumn: 18 }],
      },
      {
        name: 'criterion 2: time is transparent, so time "$c" reports the timed command',
        code: 'time "$c"\n',
        errors: [{ messageId: 'dynamicInvocation', line: 1, column: 6, endLine: 1, endColumn: 10 }],
      },
      {
        name: 'criterion 3: bash -c with a dynamic string reports embeddedCommand',
        code: 'bash -c "$x"\n',
        errors: [{ messageId: 'embeddedCommand', line: 1, column: 1, endLine: 1, endColumn: 13 }],
      },
      {
        name: 'criterion 3: sh -c with a literal string still reports embeddedCommand',
        code: "sh -c 'echo hi'\n",
        errors: [{ messageId: 'embeddedCommand', line: 1, column: 1, endLine: 1, endColumn: 16 }],
      },
      {
        name: 'criterion 3: -c clustered after another option is still an embedded command',
        code: "bash -lc 'make test'\n",
        errors: [{ messageId: 'embeddedCommand', line: 1, column: 1, endLine: 1, endColumn: 21 }],
      },
      {
        name: 'criterion 3: -c after separate shell options is still an embedded command',
        code: "bash -e -o pipefail -c 'make'\n",
        errors: [{ messageId: 'embeddedCommand', line: 1, column: 1 }],
      },
      {
        name: 'criterion 3: a shell reached through a wrapper is an embedded command',
        code: 'sudo -u deploy bash -c "$x"\n',
        errors: [{ messageId: 'embeddedCommand', line: 1, column: 1 }],
      },
      {
        name: 'criterion 3: env -S splices a string into argv, an embedded command',
        code: "env -S 'rm x'\n",
        errors: [{ messageId: 'embeddedCommand', line: 1, column: 1, endLine: 1, endColumn: 14 }],
      },
      {
        name: 'criterion 4: without the option, a dynamic invocation in a dispatcher reports',
        code: 'dispatch() {\n  "$@"\n}\n',
        errors: [{ messageId: 'dynamicInvocation', line: 2, column: 3, endLine: 2, endColumn: 7 }],
      },
      {
        name: 'criterion 4: the same invocation outside the allowed function still reports',
        code: 'dispatch() {\n  "$@"\n}\nother() {\n  "$@"\n}\n"$@"\n',
        options: DISPATCH,
        errors: [
          { messageId: 'dynamicInvocation', line: 5, column: 3, endLine: 5, endColumn: 7 },
          { messageId: 'dynamicInvocation', line: 7, column: 1, endLine: 7, endColumn: 5 },
        ],
      },
      {
        name: 'criterion 4: function names match exactly',
        code: 'dispatcher() {\n  "$@"\n}\n',
        options: DISPATCH,
        errors: [{ messageId: 'dynamicInvocation', line: 2, column: 3 }],
      },
      {
        name: 'criterion 4: an embedded command inside an allowed function still reports',
        code: 'dispatch() {\n  bash -c "$1"\n}\n',
        options: DISPATCH,
        errors: [{ messageId: 'embeddedCommand', line: 2, column: 3, endLine: 2, endColumn: 15 }],
      },
      {
        name: 'criterion 5: an added wrapper with a dynamic target reports',
        code: 'with-retry "$c"\n',
        settings: WITH_RETRY,
        errors: [{ messageId: 'dynamicInvocation', line: 1, column: 1, endLine: 1, endColumn: 16 }],
      },
      {
        name: 'criterion 5: adding a wrapper keeps the defaults (sudo still follows its target)',
        code: 'sudo "$c"\n',
        settings: WITH_RETRY,
        errors: [{ messageId: 'dynamicInvocation', line: 1, column: 1 }],
      },
      {
        name: 'criterion 5: an added wrapper has no known flags, so a flag after it is unknown',
        code: 'with-retry -n 3 curl x\n',
        settings: WITH_RETRY,
        errors: [{ messageId: 'dynamicInvocation', line: 1, column: 1 }],
      },
      {
        name: 'criterion 6: a dynamic command nested in a quoted command substitution reports',
        code: 'echo "$("$cmd")"\n',
        errors: [{ messageId: 'dynamicInvocation', line: 1, column: 9, endLine: 1, endColumn: 15 }],
      },
      {
        name: 'criterion 6: a dynamic command in an assignment value reports',
        code: 'x=$("$c")\n',
        errors: [{ messageId: 'dynamicInvocation', line: 1, column: 5, endLine: 1, endColumn: 9 }],
      },
      {
        name: 'criterion 6: a dynamic command in a process substitution reports',
        code: 'diff <("$a") b\n',
        errors: [{ messageId: 'dynamicInvocation', line: 1, column: 8, endLine: 1, endColumn: 12 }],
      },
      {
        name: 'criteria 1 and 3: each offending command in a file reports independently',
        code: 'ls\n"$a"\nbash -c "$b"\n',
        errors: [
          { messageId: 'dynamicInvocation', line: 2, column: 1 },
          { messageId: 'embeddedCommand', line: 3, column: 1 },
        ],
      },
    ],
  });
});

describe('sh/no-dynamic-invocation through the plugin', () => {
  const lint = (code: string, options?: object) =>
    verifyShell(code, {
      rules: { 'sh/no-dynamic-invocation': options ? ['error', options] : 'error' },
    });

  it('criterion 1: the dynamic-invocation message explains why the script cannot be reviewed', () => {
    const messages = lint('"$cmd" x\n');
    expect(messages).toHaveLength(1);
    const [message] = messages;
    expect(message.ruleId).toBe('sh/no-dynamic-invocation');
    expect(message.message).toBe(
      'The command this runs is not known until run time, so the script cannot be statically reviewed. Name the command with a literal word instead.',
    );
  });

  it('criterion 3: the embedded-command message is distinct', () => {
    const messages = lint('bash -c "$x"\n');
    expect(messages).toHaveLength(1);
    const [message] = messages;
    expect(message.message).toBe(
      'This runs shell code embedded in a string, which cannot be statically reviewed. Write the commands directly instead.',
    );
  });

  it('criterion 7: the rule is neither fixable nor offers suggestions', () => {
    expect(noDynamicInvocation.meta.fixable).toBeUndefined();
    expect(noDynamicInvocation.meta.hasSuggestions).toBeUndefined();
    const messages = lint('"$a"\nbash -c "$b"\n');
    expect(messages).toHaveLength(2);
    for (const message of messages) {
      expect(message.fix).toBeUndefined();
      expect(message.suggestions).toBeUndefined();
    }
  });

  it('criteria 4 and 5: combines dispatcher allowances with shared wrapper facts', () => {
    const messages = verifyShell('dispatch() { "$@"; }\nwith-retry make\n"$x"\n', {
      settings: WITH_RETRY,
      rules: { 'sh/no-dynamic-invocation': ['error', { allowInFunctions: ['dispatch'] }] },
    });
    expect(messages.map((m) => m.line)).toEqual([3]);
  });

  it('rejects an empty wrapper name', () => {
    expect(() =>
      verifyShell('ls\n', {
        settings: { sh: { transparentWrappers: [''] } },
        rules: { 'sh/no-dynamic-invocation': 'error' },
      }),
    ).toThrow(/transparentWrappers/u);
  });

  it('rejects an option that is not a list of names', () => {
    expect(() => lint('ls\n', { allowInFunctions: 'dispatch' })).toThrow(
      /Key "sh\/no-dynamic-invocation"/u,
    );
  });

  it('rejects an unknown option key', () => {
    expect(() => lint('ls\n', { allowWrapper: ['with-retry'] })).toThrow(
      /Key "sh\/no-dynamic-invocation"/u,
    );
  });
});
