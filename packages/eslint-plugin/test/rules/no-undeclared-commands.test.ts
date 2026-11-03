/**
 * `sh/no-undeclared-commands` (issue #97): with a declaration convention
 * bound in `settings.sh.declarationConvention`, every external command a file
 * uses but does not declare reports once, at its first use. With none bound,
 * the rule reports nothing.
 *
 * Fixtures declare with the reference `commentPragma` convention
 * (`# uses: jq curl`). Each case is named after the acceptance criterion it
 * proves. Expected positions are counted by hand from the fixture text
 * (1-based columns, `endColumn` exclusive) and cover the word naming the
 * command.
 *
 * @see https://eslint.org/docs/latest/integrate/nodejs-api#ruletester
 * @see https://eslint.org/docs/latest/use/configure/configuration-files#configuring-shared-settings
 * @see https://bats-core.readthedocs.io/en/stable/writing-tests.html — bats-core helpers (`run`, `load`, `skip`)
 */
import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import shPlugin, { commentPragma } from '../../src/index.js';
import { noUndeclaredCommands } from '../../src/rules/no-undeclared-commands.js';
import { verifyShell } from '../helpers.js';
import { runShellRuleTests } from '../rule-tester.js';

/** Shared settings binding the reference convention. */
const withPragma = { sh: { declarationConvention: commentPragma } };

/** One `undeclaredCommand` report for `command` on `line`, columns `[column, endColumn)`. */
function undeclared(command: string, line: number, column: number, endColumn: number) {
  return {
    messageId: 'undeclaredCommand',
    data: { command },
    line,
    column,
    endLine: line,
    endColumn,
  };
}

describe('sh/no-undeclared-commands', () => {
  runShellRuleTests('no-undeclared-commands', noUndeclaredCommands, {
    valid: [
      {
        name: 'criterion 3: every used command is declared',
        code: '# uses: jq curl\ncurl -s x | jq .\n',
        settings: withPragma,
      },
      {
        name: 'criterion 3: builtins and in-file functions need no declaration',
        code: 'log() { printf "%s\\n" "$1"; }\ncd /tmp\nlog hi\nread -r x\n',
        settings: withPragma,
      },
      {
        name: 'criterion 3: a dynamic command is not a use (no-dynamic-invocation owns it)',
        code: '"$cmd" args\n',
        settings: withPragma,
      },
      {
        name: 'criterion 4: no convention bound reports nothing on a file full of commands',
        code: 'curl -s x | jq .\ngit status\nsed -n 1p f\necho "$(date)"\nsudo rsync -a . y\n',
      },
      {
        name: 'criterion 4: settings.sh without a declarationConvention is inert',
        code: 'curl x\n',
        settings: { sh: {} },
      },
      {
        name: 'criterion 5: a configured wrapper and its wrapped command, both declared',
        code: '# uses: with-retry curl\nwith-retry curl x\n',
        settings: withPragma,
        options: [{ transparentWrappers: ['with-retry'] }],
      },
      {
        name: 'criterion 5: a configured wrapper defined as a function needs no declaration',
        code: '# uses: curl\nwith-retry() { "$@"; }\nwith-retry curl x\n',
        settings: withPragma,
        options: [{ transparentWrappers: ['with-retry'] }],
      },
      {
        name: 'bats: load and skip are bats-core helpers, not commands',
        code: '#!/usr/bin/env bats\nload test_helper\n@test "skipped" {\n  skip "not ready"\n}\n',
        settings: withPragma,
        languageOptions: { dialect: 'bats' },
      },
      {
        name: 'bats: run of a declared command is clean',
        code: '#!/usr/bin/env bats\n# uses: curl\n@test "fetch" {\n  run curl x\n}\n',
        settings: withPragma,
        languageOptions: { dialect: 'bats' },
      },
    ],
    invalid: [
      {
        name: 'criterion 3: an undeclared command reports at its first use, once',
        code: '# uses: jq\njq .\ncurl a\ncurl b\n',
        settings: withPragma,
        errors: [undeclared('curl', 3, 1, 5)],
      },
      {
        name: 'criterion 3: each undeclared command reports once, in first-use order',
        code: 'git pull\nmake\ngit push\n',
        settings: withPragma,
        errors: [undeclared('git', 1, 1, 4), undeclared('make', 2, 1, 5)],
      },
      {
        name: 'criterion 3: a command first used inside $(…) reports there',
        code: 'echo "$(date +%s)"\ndate\n',
        settings: withPragma,
        errors: [undeclared('date', 1, 9, 13)],
      },
      {
        name: 'criterion 3: commands inside a function body report',
        code: 'f() { tar -czf a.tgz .; }\n',
        settings: withPragma,
        errors: [undeclared('tar', 1, 7, 10)],
      },
      {
        name: 'criterion 3: a bash-only builtin is a command in a posix file',
        code: 'mapfile -t lines < f\necho ok\n',
        settings: withPragma,
        languageOptions: { dialect: 'posix' },
        errors: [undeclared('mapfile', 1, 1, 8)],
      },
      {
        name: 'criterion 3: a default wrapper and its wrapped command both report',
        code: '# uses: curl\nsudo rsync -a . x\n',
        settings: withPragma,
        errors: [undeclared('sudo', 2, 1, 5), undeclared('rsync', 2, 6, 11)],
      },
      {
        name: 'criterion 3: a non-ASCII command name is named and located in UTF-16 columns',
        code: 'echo "😀"\nöl-tool x\n',
        settings: withPragma,
        errors: [undeclared('öl-tool', 2, 1, 8)],
      },
      {
        name: 'criterion 5: with-retry curl counts as a use of curl',
        code: '# uses: with-retry\nwith-retry curl x\n',
        settings: withPragma,
        options: [{ transparentWrappers: ['with-retry'] }],
        errors: [undeclared('curl', 2, 12, 16)],
      },
      {
        name: 'criterion 5: without the option, with-retry is the only command',
        code: 'with-retry curl x\n',
        settings: withPragma,
        errors: [undeclared('with-retry', 1, 1, 11)],
      },
      {
        name: 'criterion 5: configured wrappers add to the defaults rather than replacing them',
        code: '# uses: with-retry sudo\nsudo curl x\nwith-retry jq .\n',
        settings: withPragma,
        options: [{ transparentWrappers: ['with-retry'] }],
        errors: [undeclared('curl', 2, 6, 10), undeclared('jq', 3, 12, 14)],
      },
      {
        name: 'bats: run curl reports curl, not run',
        code: '#!/usr/bin/env bats\n@test "fetch" {\n  run curl x\n}\n',
        settings: withPragma,
        languageOptions: { dialect: 'bats' },
        errors: [undeclared('curl', 3, 7, 11)],
      },
      {
        name: 'bats: run with its own options still reports the command it runs',
        code: '#!/usr/bin/env bats\n@test "fails" {\n  run ! jq -e .\n}\n',
        settings: withPragma,
        languageOptions: { dialect: 'bats' },
        errors: [undeclared('jq', 3, 9, 11)],
      },
      {
        name: 'bats: run is a command outside the bats dialect',
        code: 'run curl x\n',
        settings: withPragma,
        errors: [undeclared('run', 1, 1, 4)],
      },
    ],
  });

  describe('configuration', () => {
    it('the rule has no declarationConvention option; conventions bind through settings', () => {
      // A cloneable stand-in, so the schema (not structuredClone) is what rejects it.
      expect(() =>
        verifyShell('curl x\n', {
          rules: {
            'sh/no-undeclared-commands': ['error', { declarationConvention: {} }],
          },
        }),
      ).toThrow(/should NOT have additional properties|must NOT have additional properties/u);
    });

    it('a settings value that is not a convention stops linting with a named error', () => {
      expect(() =>
        new Linter().verify(
          'curl x\n',
          {
            files: ['**/*.sh'],
            plugins: { sh: shPlugin },
            language: 'sh/sh',
            settings: { sh: { declarationConvention: 'uses' } },
            rules: { 'sh/no-undeclared-commands': 'error' },
          },
          { filename: 'script.sh' },
        ),
      ).toThrow(/settings\.sh\.declarationConvention/u);
    });
  });
});
