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

/** Where `commentPragma`'s hint says to add a pragma line in a file without a shebang. */
const FIRST_LINE = 'as the first line of the file';
/** …and in a file that starts with a shebang. */
const BELOW_SHEBANG = 'on a line below the shebang';

/**
 * One `undeclaredCommand` report for `command` on `line`, columns
 * `[column, endColumn)`, with `commentPragma`'s hint to add the pragma `where`.
 * The exact full message text is pinned separately, in the "message" block.
 */
function undeclared(
  command: string,
  line: number,
  column: number,
  endColumn: number,
  where: string = FIRST_LINE,
) {
  return {
    messageId: 'undeclaredCommand',
    data: { command, howToDeclare: `Add \`# uses: ${command}\` ${where}.` },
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
      ...['/tmp/run', './run', 'tools/run'].map((path) => ({
        name: `bats: declared external ${path} does not execute its argument`,
        code: `# uses: ${path}\n${path} foo\n`,
        settings: withPragma,
        languageOptions: { dialect: 'bats' as const },
      })),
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
        errors: [undeclared('curl', 3, 7, 11, BELOW_SHEBANG)],
      },
      {
        name: 'bats: run with its own options still reports the command it runs',
        code: '#!/usr/bin/env bats\n@test "fails" {\n  run ! jq -e .\n}\n',
        settings: withPragma,
        languageOptions: { dialect: 'bats' },
        errors: [undeclared('jq', 3, 9, 11, BELOW_SHEBANG)],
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

  /**
   * Issue #283: the report says how to declare the command, in the
   * convention's own syntax. Expected messages are written out in full.
   */
  describe('message', () => {
    /** Lints `code` with only this rule and `settings.sh.declarationConvention` = `convention`. */
    function lint(code: string, convention: unknown = commentPragma, dialect?: string) {
      return new Linter().verify(
        code,
        {
          files: ['**/*.sh'],
          plugins: { sh: shPlugin },
          language: 'sh/sh',
          ...(dialect ? { languageOptions: { dialect } } : {}),
          settings: { sh: { declarationConvention: convention } },
          rules: { 'sh/no-undeclared-commands': 'error' },
        },
        { filename: 'script.sh' },
      );
    }

    const messages = (code: string, convention?: unknown) =>
      lint(code, convention).map((m) => m.message);

    it('without a shebang, says to add the pragma as the first line', () => {
      expect(messages('curl -fsS x\n')).toEqual([
        "'curl' is used but not declared. Add `# uses: curl` as the first line of the file.",
      ]);
    });

    it('with a shebang, says to add the pragma below it', () => {
      expect(messages('#!/usr/bin/env bash\nset -eu\ncurl -fsS x\n')).toEqual([
        "'curl' is used but not declared. Add `# uses: curl` on a line below the shebang.",
      ]);
    });

    it('names each command in its own hint', () => {
      expect(messages('#!/bin/sh\n# uses: jq\ngit pull\njq . f\nmake\n')).toEqual([
        "'git' is used but not declared. Add `# uses: git` on a line below the shebang.",
        "'make' is used but not declared. Add `# uses: make` on a line below the shebang.",
      ]);
    });

    it('a name a pragma cannot express gets the generic sentence', () => {
      // A quoted command word with a space: `# uses: my tool` would declare two names.
      expect(messages("'my tool' x\n")).toEqual([
        "'my tool' is used but not declared. Declare it with the project's declaration convention.",
      ]);
    });

    it('a convention without the hook gets the generic sentence', () => {
      const plain = { declaredCommands: () => [] };
      expect(messages('curl x\n', plain)).toEqual([
        "'curl' is used but not declared. Declare it with the project's declaration convention.",
      ]);
    });

    it("a custom convention's hint is used verbatim", () => {
      const manifest = {
        declaredCommands: () => [],
        declarationHint: (command: string) => `Add "${command}" to deps.txt.`,
      };
      expect(messages('curl x\n', manifest)).toEqual([
        '\'curl\' is used but not declared. Add "curl" to deps.txt.',
      ]);
    });

    it('declarationHint receives the frozen file view, never the rule context', () => {
      const received: unknown[] = [];
      const convention = {
        declaredCommands: () => [],
        declarationHint: (_command: string, _sourceCode: unknown, file: unknown) => {
          received.push(file);
          return null;
        },
      };
      lint('curl x\n', convention);
      expect(received).toHaveLength(1);
      expect(Object.keys(received[0] as object).sort()).toEqual([
        'cwd',
        'filename',
        'physicalFilename',
      ]);
      expect(Object.isFrozen(received[0])).toBe(true);
    });

    it('a hint that is not null or a single-line string stops linting with a named error', () => {
      for (const bad of ['', 'two\nlines', 42]) {
        const broken = { declaredCommands: () => [], declarationHint: () => bad };
        expect(() => lint('curl x\n', broken)).toThrow(
          /Invalid settings\.sh\.declarationConvention: `declarationHint` must return null or a non-empty single-line string/u,
        );
      }
    });

    it('a declarationHint that is not a function is rejected where the convention is bound', () => {
      const broken = { declaredCommands: () => [], declarationHint: 'add it' };
      expect(() => lint('curl x\n', broken)).toThrow(
        /Invalid settings\.sh\.declarationConvention: its optional `declarationHint` hook must be a function when present, but got string\./u,
      );
    });

    /**
     * Follows a report's hint literally: inserts the backquoted text as a new
     * line where the hint says, as a person would by hand.
     */
    function followHint(code: string, message: string): string {
      const match =
        /Add `([^`]+)` (on a line below the shebang|as the first line of the file)\.$/u.exec(
          message,
        );
      if (!match) throw new Error(`no copyable hint in: ${message}`);
      const [, line, where] = match;
      // Typed in the file's own line ending, as an editor would.
      const eol = code.includes('\r\n') ? '\r\n' : '\n';
      if (where === 'as the first line of the file') return `${line}${eol}${code}`;
      const firstNewline = code.indexOf('\n');
      // A shebang with no line ending is the whole file: the new line goes after it.
      if (firstNewline === -1) return `${code}${eol}${line}${eol}`;
      return `${code.slice(0, firstNewline + 1)}${line}${eol}${code.slice(firstNewline + 1)}`;
    }

    it("followHint inserts in the file's own line ending (CRLF stays CRLF)", () => {
      const message =
        "'curl' is used but not declared. Add `# uses: curl` on a line below the shebang.";
      expect(followHint('#!/bin/sh\r\ncurl x\r\n', message)).toBe(
        '#!/bin/sh\r\n# uses: curl\r\ncurl x\r\n',
      );
      expect(followHint('#!/bin/sh', message)).toBe('#!/bin/sh\n# uses: curl\n');
    });

    for (const [name, code, dialect] of [
      ['no shebang, no header', 'curl -fsS x | jq .\n'],
      ['shebang only', '#!/usr/bin/env bash\ncurl -fsS x | jq .\n'],
      [
        'shebang, comments and an existing pragma',
        '#!/usr/bin/env bash\n# Fetch the data.\n# uses: tar\n\nset -euo pipefail\ntar -x\ncurl -fsS x | jq .\n',
      ],
      ['CRLF line endings', '#!/bin/sh\r\ncurl x\r\n'],
      ['CRLF, no shebang', 'curl x\r\njq . f\r\n'],
      ['bats', '#!/usr/bin/env bats\n@test "x" {\n  run curl x\n}\n', 'bats'],
    ] as const) {
      it(`following each hint literally clears every finding: ${name}`, () => {
        let current: string = code;
        let findings = lint(current, commentPragma, dialect);
        expect(findings.length).toBeGreaterThan(0);
        for (const { message } of findings) current = followHint(current, message);
        findings = lint(current, commentPragma, dialect);
        expect(findings).toEqual([]);
      });
    }
  });
});
