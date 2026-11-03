/**
 * `sh/require-network-wrapper` (issue #99): every network command must be run
 * through the configured wrapper; with no wrapper configured the rule is
 * inert.
 *
 * Each case is named after the acceptance criterion it proves. Expected
 * report positions are counted by hand from the fixture text (1-based
 * columns, `endColumn` exclusive); the rule reports the whole simple command
 * that runs the network client. `retry` is a stand-in wrapper name chosen by
 * these tests: the rule ships no wrapper.
 *
 * @see https://git-scm.com/docs/git#_options — git's global options before the subcommand
 * @see https://eslint.org/docs/latest/integrate/nodejs-api#ruletester
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ShAnalyzeMaxDepthError } from 'sh-ast/analyze';
import { describe, expect, it } from 'vitest';
import { requireNetworkWrapper } from '../../src/rules/require-network-wrapper.js';
import { verifyShell } from '../helpers.js';
import { runShellRuleTests } from '../rule-tester.js';

/** The wrapper configured in most cases. */
const RETRY = [{ wrapper: 'retry' }];

/** `retry`, declared with its `-n <count>` option. */
const RETRY_WITH_FLAGS = [{ wrapper: { names: ['retry'], argFlags: ['-n'] } }];

describe('sh/require-network-wrapper', () => {
  runShellRuleTests('require-network-wrapper', requireNetworkWrapper, {
    valid: [
      // Criterion 3: no configured wrapper means no policy.
      { name: 'criterion 3: with no options the rule is inert', code: 'curl x\nwget y\n' },
      {
        name: 'criterion 3: with an empty options object the rule is inert',
        code: 'curl x\n',
        options: [{}],
      },
      {
        name: 'criterion 3: commands without a wrapper are still inert',
        code: 'aws s3 ls\n',
        options: [{ commands: ['aws'] }],
      },

      // Criterion 4: wrapping semantics.
      { name: 'criterion 4: retry curl x is wrapped', code: 'retry curl x\n', options: RETRY },
      {
        name: 'criterion 4: retry -n 3 curl x is wrapped when retry is declared with its flag shape',
        code: 'retry -n 3 curl x\n',
        options: RETRY_WITH_FLAGS,
      },
      {
        name: 'criterion 4: an undeclared wrapper flag leaves the wrapped command unknown, which is not guessed',
        code: 'retry -n 3 curl x\n',
        options: RETRY,
      },
      {
        name: 'criterion 4: the wrapper encloses a default transparent wrapper (retry sudo curl)',
        code: 'retry sudo curl x\n',
        options: RETRY,
      },
      {
        name: 'criterion 4: a default transparent wrapper encloses the wrapper (sudo retry curl)',
        code: 'sudo retry curl x\n',
        options: RETRY,
      },
      {
        name: 'criterion 4: a wrapper named after a default wrapper keeps its option shape (timeout 10 curl)',
        code: 'timeout 10 curl x\n',
        options: [{ wrapper: 'timeout' }],
      },
      {
        name: 'criterion 4: any name of a multi-name wrapper counts',
        code: 'with-retry curl x\n',
        options: [{ wrapper: { names: ['retry', 'with-retry'] } }],
      },
      {
        name: 'criterion 4: a network command name as an argument is not a command',
        code: 'echo curl wget ssh\n',
        options: RETRY,
      },
      {
        name: 'criterion 4: command -v only looks curl up; it never runs it',
        code: 'command -v curl\n',
        options: RETRY,
      },
      {
        name: 'criterion 4: a dynamic command word is not guessed to be a network command',
        code: '"$client" x\n',
        options: RETRY,
      },

      // Criterion 2: git subcommands.
      { name: 'criterion 2: git status is clean', code: 'git status\n', options: RETRY },
      { name: 'criterion 2: git log is clean', code: 'git -C dir log\n', options: RETRY },
      { name: 'criterion 2: bare git runs no subcommand', code: 'git\n', options: RETRY },
      {
        name: 'criterion 2: a dynamic git subcommand is not guessed',
        code: 'git "$op" origin\n',
        options: RETRY,
      },
      {
        name: 'criterion 2: git --version fetch prints the version and runs no subcommand',
        code: 'git --version fetch\n',
        options: RETRY,
      },
      {
        name: 'criterion 2: git --help push shows help and runs no subcommand',
        code: 'git --help push\n',
        options: RETRY,
      },
      {
        name: 'criterion 2: retry git -C dir push is wrapped',
        code: 'retry git -C dir push\n',
        options: RETRY,
      },
      {
        name: 'criterion 2: a configured commands list replaces the defaults',
        code: 'curl x\n',
        options: [{ commands: ['aws'], wrapper: 'retry' }],
      },
      {
        name: 'criterion 2: a configured git keeps its subcommand restriction',
        code: 'git status\n',
        options: [{ commands: ['git'], wrapper: 'retry' }],
      },

      // Review: a path to the wrapper (or to a default wrapper) is that wrapper.
      {
        name: 'paths: a wrapper run by path wraps (/usr/local/bin/retry curl x)',
        code: '/usr/local/bin/retry curl x\n',
        options: RETRY,
      },
      {
        name: 'paths: a wrapper and a command both run by path',
        code: '/usr/local/bin/retry /usr/bin/curl x\n',
        options: RETRY,
      },
      {
        name: 'paths: a wrapper run by path keeps its declared flag shape',
        code: '/usr/local/bin/retry -n 3 curl x\n',
        options: RETRY_WITH_FLAGS,
      },
      {
        name: 'paths: a default wrapper run by path is followed to the wrapper inside it',
        code: '/usr/bin/sudo ./retry curl x\n',
        options: RETRY,
      },
      {
        name: 'paths: only the basename is compared, not a prefix of it',
        code: '/usr/bin/curly x\n',
        options: RETRY,
      },
      {
        name: 'paths: a word ending in a slash has no basename to match',
        code: 'curl/ x\n',
        options: RETRY,
      },

      // Criterion 5: nested commands, wrapped.
      {
        name: 'criterion 5: a wrapped command inside $(…) is clean',
        code: 'body=$(retry curl x)\n',
        options: RETRY,
      },
    ],
    invalid: [
      // Criterion 4: wrapping semantics.
      {
        name: 'criterion 4: curl x reports, naming the command and the wrapper',
        code: 'curl x\n',
        options: RETRY,
        errors: [
          {
            messageId: 'unwrappedCommand',
            data: { command: 'curl', wrapper: 'retry' },
            line: 1,
            column: 1,
            endLine: 1,
            endColumn: 7,
          },
        ],
      },
      {
        name: 'criterion 4: retry echo; curl x reports curl, which retry does not wrap',
        code: 'retry echo; curl x\n',
        options: RETRY,
        errors: [{ messageId: 'unwrappedCommand', line: 1, column: 13, endLine: 1, endColumn: 19 }],
      },
      {
        name: 'criterion 4: a default transparent wrapper is not the configured wrapper (sudo curl)',
        code: 'sudo curl x\n',
        options: RETRY,
        errors: [{ messageId: 'unwrappedCommand', line: 1, column: 1, endLine: 1, endColumn: 12 }],
      },
      {
        name: 'criterion 4: a multi-name wrapper is named with all its names',
        code: 'curl x\n',
        options: [{ wrapper: { names: ['retry', 'with-retry'] } }],
        errors: [{ message: '`curl` must be run through `retry` or `with-retry`.' }],
      },
      {
        name: 'criterion 4: a command in a function body reports',
        code: 'f() { curl x; }\n',
        options: RETRY,
        errors: [{ messageId: 'unwrappedCommand', line: 1, column: 7, endLine: 1, endColumn: 13 }],
      },

      // Criterion 2: default commands and git subcommands.
      {
        name: 'criterion 2: every default network command reports',
        code: 'wget u\nnc h 80\nssh h\nscp a h:b\nrsync a h:b\n',
        options: RETRY,
        errors: [
          { message: '`wget` must be run through `retry`.', line: 1, column: 1, endColumn: 7 },
          { message: '`nc` must be run through `retry`.', line: 2, column: 1, endColumn: 8 },
          { message: '`ssh` must be run through `retry`.', line: 3, column: 1, endColumn: 6 },
          { message: '`scp` must be run through `retry`.', line: 4, column: 1, endColumn: 10 },
          { message: '`rsync` must be run through `retry`.', line: 5, column: 1, endColumn: 12 },
        ],
      },
      {
        name: 'criterion 2: git -C dir fetch reports as git fetch',
        code: 'git -C dir fetch\n',
        options: RETRY,
        errors: [
          {
            messageId: 'unwrappedCommand',
            data: { command: 'git fetch', wrapper: 'retry' },
            line: 1,
            column: 1,
            endLine: 1,
            endColumn: 17,
          },
        ],
      },
      {
        name: 'criterion 2: git clone, pull, and push report',
        code: 'git clone u\ngit pull\ngit push origin main\n',
        options: RETRY,
        errors: [
          { message: '`git clone` must be run through `retry`.', line: 1 },
          { message: '`git pull` must be run through `retry`.', line: 2 },
          { message: '`git push` must be run through `retry`.', line: 3 },
        ],
      },
      {
        name: 'criterion 2: git global options with attached and separate operands are skipped',
        code: 'git --git-dir=.git fetch\ngit -c a=b --no-pager push\ngit --work-tree w pull\n',
        options: RETRY,
        errors: [
          { message: '`git fetch` must be run through `retry`.', line: 1 },
          { message: '`git push` must be run through `retry`.', line: 2 },
          { message: '`git pull` must be run through `retry`.', line: 3 },
        ],
      },
      {
        name: 'criterion 2: alsoTreatAsNetwork adds to the default commands',
        code: 'aws s3 ls\ncurl x\n',
        options: [{ wrapper: 'retry', alsoTreatAsNetwork: ['aws'] }],
        errors: [
          { message: '`aws` must be run through `retry`.', line: 1 },
          { message: '`curl` must be run through `retry`.', line: 2 },
        ],
      },
      {
        name: 'criterion 2: a configured commands list is checked',
        code: 'aws s3 ls\n',
        options: [{ commands: ['aws'], wrapper: 'retry' }],
        errors: [
          { message: '`aws` must be run through `retry`.', line: 1, column: 1, endColumn: 10 },
        ],
      },
      {
        name: 'criterion 2: a configured git still matches its network subcommands',
        code: 'git push\n',
        options: [{ commands: ['git'], wrapper: 'retry' }],
        errors: [{ message: '`git push` must be run through `retry`.' }],
      },

      {
        name: 'report positions are UTF-16 columns after multibyte text (CJK, emoji)',
        // `echo "你好 🎉"; ` is 14 UTF-16 code units: 🎉 is a surrogate pair.
        code: 'echo "你好 🎉"; curl x\n',
        options: RETRY,
        errors: [{ messageId: 'unwrappedCommand', line: 1, column: 15, endLine: 1, endColumn: 21 }],
      },

      // Review: a path to a network command does not bypass the policy.
      {
        name: 'paths: /usr/bin/curl x reports as curl',
        code: '/usr/bin/curl x\n',
        options: RETRY,
        errors: [
          {
            messageId: 'unwrappedCommand',
            data: { command: 'curl', wrapper: 'retry' },
            line: 1,
            column: 1,
            endLine: 1,
            endColumn: 16,
          },
        ],
      },
      {
        name: 'paths: a relative path ./bin/curl x reports as curl',
        code: './bin/curl x\n',
        options: RETRY,
        errors: [{ message: '`curl` must be run through `retry`.', column: 1, endColumn: 13 }],
      },
      {
        name: 'paths: a default wrapper run by path is followed to the command (/usr/bin/sudo curl)',
        code: '/usr/bin/sudo curl x\n',
        options: RETRY,
        errors: [{ message: '`curl` must be run through `retry`.', column: 1, endColumn: 21 }],
      },
      {
        name: 'paths: git run by path keeps its subcommand matching',
        code: '/usr/bin/git -C dir fetch\n',
        options: RETRY,
        errors: [{ message: '`git fetch` must be run through `retry`.', column: 1, endColumn: 26 }],
      },

      // Criterion 5: nested commands.
      {
        name: 'criterion 5: curl inside $(…) reports',
        code: 'echo "$(curl x)"\n',
        options: RETRY,
        errors: [{ messageId: 'unwrappedCommand', line: 1, column: 9, endLine: 1, endColumn: 15 }],
      },
      {
        name: 'criterion 5: a wrapper outside $(…) does not wrap the command inside it',
        code: 'retry echo "$(curl x)"\n',
        options: RETRY,
        errors: [{ messageId: 'unwrappedCommand', line: 1, column: 15, endLine: 1, endColumn: 21 }],
      },
      {
        name: 'criterion 5: curl inside $(…) in an assignment value reports',
        code: 'x=$(curl y)\n',
        options: RETRY,
        errors: [{ messageId: 'unwrappedCommand', line: 1, column: 5, endLine: 1, endColumn: 11 }],
      },
    ],
  });
});

describe('sh/require-network-wrapper: inertness (criterion 3)', () => {
  // `elif` nests one level per branch, so this file parses but exceeds the
  // command analyzer's recursion guard: any rule that enumerates its
  // commands crashes on it.
  const deeplyNested = `if a; then b; ${'elif c; then d; '.repeat(600)}fi\ncurl x\n`;

  it('with no wrapper, never analyzes the file, so it cannot throw', () => {
    expect(verifyShell(deeplyNested, { rules: { 'sh/require-network-wrapper': 'error' } })).toEqual(
      [],
    );
  });

  it('with a wrapper, the same file is analyzed, and the depth guard fails closed', () => {
    expect(() =>
      verifyShell(deeplyNested, {
        rules: { 'sh/require-network-wrapper': ['error', { wrapper: 'retry' }] },
      }),
    ).toThrow(ShAnalyzeMaxDepthError);
  });
});

describe('sh/require-network-wrapper: options validation', () => {
  it.each([
    ['an empty wrapper name', { wrapper: '' }],
    ['a wrapper spec without names', { wrapper: { argFlags: ['-n'] } }],
    ['an unknown option', { wrapper: 'retry', domains: ['example.com'] }],
  ])('rejects %s', (_label, options) => {
    expect(() =>
      verifyShell('curl x\n', { rules: { 'sh/require-network-wrapper': ['error', options] } }),
    ).toThrow(/Key "sh\/require-network-wrapper"/);
  });
});

describe('sh/require-network-wrapper: docs page examples', () => {
  const page = readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      '..',
      '..',
      'docs',
      'rules',
      'require-network-wrapper.md',
    ),
    'utf8',
  );
  /** The `sh` fence that follows `heading` in the page. */
  const sampleAfter = (heading: string): string => {
    const match = new RegExp(`${heading}\\n[\\s\\S]*?\`\`\`sh\\n([\\s\\S]*?)\`\`\``).exec(page);
    return match?.[1] ?? '';
  };
  const lint = (code: string) =>
    verifyShell(code, { rules: { 'sh/require-network-wrapper': ['error', { wrapper: 'retry' }] } });

  it('reports every line of the Incorrect example, once', () => {
    expect(lint(sampleAfter('### Incorrect')).map(({ line }) => line)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('reports nothing in the Correct example', () => {
    expect(lint(sampleAfter('### Correct'))).toEqual([]);
  });
});
