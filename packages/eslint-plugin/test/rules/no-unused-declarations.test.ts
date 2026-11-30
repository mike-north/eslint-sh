/**
 * `sh/no-unused-declarations` (issue #98): with a declaration convention
 * bound in `settings.sh.declarationConvention`, every declaration of a
 * command the file never uses reports once, at the declaration's `range`,
 * and carries the convention's `removeDeclaration` edit as its fix. With no
 * convention bound, the rule reports nothing.
 *
 * Fixtures declare with the reference `commentPragma` convention
 * (`# uses: jq curl`). Each case is named after the acceptance criterion it
 * proves. Expected positions are counted by hand from the fixture text
 * (1-based UTF-16 columns, `endColumn` exclusive) and cover exactly the
 * declared name. Expected fix outputs follow `commentPragma`'s documented
 * edit: one name and the whitespace that separated it, or the whole pragma
 * line with its `\n` / `\r\n` when the name was the line's last.
 *
 * `RuleTester` applies one fix pass. ESLint skips a fix whose range overlaps
 * or touches one it already applied in that pass, so when several names on
 * one line are unused a single pass removes only the first; `eslint --fix`
 * keeps passing until nothing changes. The "fix to completion" tests run
 * that multi-pass loop through `Linter.verifyAndFix`.
 *
 * @see https://eslint.org/docs/latest/integrate/nodejs-api#ruletester
 * @see https://eslint.org/docs/latest/integrate/nodejs-api#linterverifyandfix
 * @see https://eslint.org/docs/latest/extend/custom-rules#applying-fixes
 * @see https://eslint.org/docs/latest/use/configure/configuration-files#configuring-shared-settings
 */
import { spawnSync } from 'node:child_process';
import { Linter } from 'eslint';
import type { Linter as LinterNS } from 'eslint';
import { describe, expect, it } from 'vitest';
import shPlugin, { commentPragma } from '../../src/index.js';
import type { DeclarationConvention } from '../../src/index.js';
import type { ShellDialect } from '../../src/language/shell-language-options.js';
import { noUnusedDeclarations } from '../../src/rules/no-unused-declarations.js';
import { verifyShell } from '../helpers.js';
import { runShellRuleTests } from '../rule-tester.js';

/** Shared settings binding the reference convention. */
const withPragma = { sh: { declarationConvention: commentPragma } };

/** `commentPragma`'s declarations, without its edit hook (criterion 3). */
const pragmaWithoutHook: DeclarationConvention = {
  declaredCommands: commentPragma.declaredCommands,
};

/** `commentPragma`'s declarations, with an edit hook that declines every removal. */
const pragmaDecliningRemoval: DeclarationConvention = {
  declaredCommands: commentPragma.declaredCommands,
  removeDeclaration: () => null,
};

/** One `unusedDeclaration` report for `command` on `line`, columns `[column, endColumn)`. */
function unused(command: string, line: number, column: number, endColumn: number) {
  return {
    messageId: 'unusedDeclaration',
    data: { command },
    line,
    column,
    endLine: line,
    endColumn,
  };
}

describe('sh/no-unused-declarations', () => {
  runShellRuleTests('no-unused-declarations', noUnusedDeclarations, {
    valid: [
      {
        name: 'keeps an external dependency after Zsh unfunction removes its namesake',
        code: '# uses: date\ndate() { :; }\nfn=date\nunfunction "$fn"\ndate -u +%Z\n',
        settings: withPragma,
        languageOptions: { dialect: 'zsh' },
      },
      {
        name: 'criterion 1: every declared command is used',
        code: '# uses: jq curl\ncurl -s x | jq .\n',
        settings: withPragma,
      },
      {
        name: 'criterion 1: a command used only inside $(…) is used',
        code: '# uses: date\necho "$(date +%s)"\n',
        settings: withPragma,
      },
      {
        name: 'criterion 1: a command used only inside a function that is never called is used',
        code: '# uses: tar\npack() { tar -czf a.tgz .; }\n',
        settings: withPragma,
      },
      {
        name: 'criterion 1: a command run by path is used under that path',
        code: '# uses: ./build.sh\n./build.sh --release\n',
        settings: withPragma,
      },
      {
        name: 'criterion 4: no convention bound reports nothing, even for stale declarations',
        code: '# uses: jq curl git\necho hi\n',
      },
      {
        name: 'criterion 4: settings.sh without a declarationConvention is inert',
        code: '# uses: jq\necho hi\n',
        settings: { sh: {} },
      },
      {
        name: 'criterion 5: a command used only through a configured wrapper is used',
        code: '# uses: with-retry curl\nwith-retry curl x\n',
        settings: { sh: { ...withPragma.sh, transparentWrappers: ['with-retry'] } },
      },
      {
        name: 'criterion 5: a command used only through a default wrapper is used',
        code: '# uses: sudo rsync\nsudo rsync -a . host:\n',
        settings: withPragma,
      },
      {
        name: 'criterion 5: a command bats run executes is used in a bats file',
        code: '#!/usr/bin/env bats\n# uses: curl\n@test "fetch" {\n  run curl x\n}\n',
        settings: withPragma,
        languageOptions: { dialect: 'bats' },
      },
      {
        name: 'criterion 6: a multibyte command name that is used is not reported',
        code: '# uses: 工具 öl-tool\n工具 x\nöl-tool y\n',
        settings: withPragma,
      },
      {
        name: 'incomplete usage: a dynamic command word could run any declared name, so nothing reports',
        code: '# uses: jq\n"$tool" .\n',
        settings: withPragma,
      },
      {
        name: 'incomplete usage: "$@" dispatch reports nothing',
        code: '# uses: jq curl\n"$@"\n',
        settings: withPragma,
      },
      {
        name: 'incomplete usage: a for-loop variable in command position reports nothing',
        code: '# uses: jq\nfor tool in jq; do "$tool" --version; done\n',
        settings: withPragma,
      },
      {
        name: 'incomplete usage: a trap whose action is a code string reports nothing',
        code: '# uses: rm\ntrap \'rm -f "$tmp"\' EXIT\n',
        settings: withPragma,
      },
      {
        name: 'incomplete usage: a code-string trap behind a multi-wrapper chain reports nothing',
        code: "# uses: jq\nsudo -u x env FOO=1 trap 'rm x' EXIT\n",
        settings: withPragma,
      },
      {
        name: 'incomplete usage: ksh93 command text cannot prove a declaration unused',
        code: "# uses: jq\nksh93 -c 'jq . f'\n",
        settings: withPragma,
      },
      {
        name: 'incomplete usage: bash -c runs an embedded command string, so nothing reports',
        code: "# uses: jq\nbash -c 'jq . f'\n",
        settings: withPragma,
      },
      {
        name: 'incomplete usage: sh -c runs an embedded command string, so nothing reports',
        code: "# uses: jq\nsh -c 'jq . f'\n",
        settings: withPragma,
      },
      {
        name: 'incomplete usage: env -S runs an embedded command string, so nothing reports',
        code: "# uses: jq\nenv -S 'jq . f'\n",
        settings: withPragma,
      },
      {
        name: 'incomplete usage: eval reports nothing',
        code: "# uses: jq\neval 'jq . f'\n",
        settings: withPragma,
      },
      {
        name: 'incomplete usage: an unknowable command behind a configured wrapper reports nothing',
        code: '# uses: jq\nwith-retry "$tool" x\n',
        settings: { sh: { ...withPragma.sh, transparentWrappers: ['with-retry'] } },
      },
      {
        name: 'incomplete usage: bats run of an unknowable command reports nothing in a bats file',
        code: '#!/usr/bin/env bats\n# uses: jq\n@test "dispatch" {\n  run "$tool"\n}\n',
        settings: withPragma,
        languageOptions: { dialect: 'bats' },
      },
      {
        name: 'argument use: a name that xargs runs is used',
        code: "# uses: jq\nprintf '%s\\n' a.json | xargs jq .\n",
        settings: withPragma,
      },
      {
        name: 'argument use: a name that find -exec runs is used',
        code: '# uses: jq\nfind . -name x -exec jq . {} \;\n',
        settings: withPragma,
      },
      {
        name: 'basename: /usr/bin/jq is a use of jq',
        code: '# uses: jq\n/usr/bin/jq . f\n',
        settings: withPragma,
      },
      {
        name: 'basename: ./bin/jq is a use of jq',
        code: '# uses: jq\n./bin/jq . f\n',
        settings: withPragma,
      },
      {
        name: 'basename: a path argument is a use of its basename',
        code: '# uses: jq\nxargs /usr/bin/jq . < list\n',
        settings: withPragma,
      },
      {
        name: 'incomplete usage: bash -c run by path still runs an embedded command string',
        code: "# uses: jq\n/bin/bash -c 'jq .'\n",
        settings: withPragma,
      },
      {
        name: 'incomplete usage: env -S run by path still runs an embedded command string',
        code: "# uses: jq\n/usr/bin/env -S 'jq .'\n",
        settings: withPragma,
      },
      {
        name: 'incomplete usage: a shell by path run through env by path is followed to -c',
        code: "# uses: jq\n/usr/bin/env /bin/sh -c 'jq .'\n",
        settings: withPragma,
      },
      {
        name: 'incomplete usage: sourcing a file with . reports nothing',
        code: '# uses: jq\n. ./lib.sh\n',
        settings: withPragma,
      },
      {
        name: 'incomplete usage: sourcing a file with source reports nothing',
        code: '# uses: jq\nsource ./lib.sh\n',
        settings: withPragma,
      },
      {
        name: 'incomplete usage: piping into a shell (curl x | bash) reports nothing',
        code: '# uses: jq curl\ncurl -fsSL x | bash\n',
        settings: withPragma,
      },
      {
        name: 'incomplete usage: a shell reading a script on stdin (bash < script) reports nothing',
        code: '# uses: jq\nbash < script\n',
        settings: withPragma,
      },
      {
        name: 'incomplete usage: a shell by path reading stdin reports nothing',
        code: '# uses: jq\n/bin/sh < script\n',
        settings: withPragma,
      },
      {
        name: 'incomplete usage: bash -s reads its commands from stdin',
        code: '# uses: jq\nbash -s -- arg < script\n',
        settings: withPragma,
      },
      {
        name: 'incomplete usage: xargs sh -c passes a command string to a shell',
        code: '# uses: jq\nxargs sh -c "jq ."\n',
        settings: withPragma,
      },
      {
        name: 'incomplete usage: find -exec sh -c passes a command string to a shell',
        code: '# uses: jq\nfind . -exec sh -c "jq ." \;\n',
        settings: withPragma,
      },
      {
        name: 'incomplete usage: setsid -f bash -c passes a command string to a shell',
        // `jq` here is also a whole argument word, so it is used either way.
        code: '# uses: jq\nsetsid -f bash -c jq\n',
        settings: withPragma,
      },
      {
        name: 'incomplete usage: setsid -f bash -c with a multi-word command string',
        code: '# uses: jq\nsetsid -f bash -c "jq . f"\n',
        settings: withPragma,
      },
      {
        name: 'incomplete usage: busybox sh -c passes a command string to a shell',
        code: '# uses: jq\nbusybox sh -c "jq . f"\n',
        settings: withPragma,
      },
      {
        name: 'incomplete usage: a clustered -c after a shell path argument counts too',
        code: '# uses: jq\nxargs /bin/bash -ec "jq ."\n',
        settings: withPragma,
      },
    ],
    invalid: [
      {
        name: 'criterion 1: an unused declaration reports at its range',
        code: '# uses: jq curl\njq .\n',
        settings: withPragma,
        errors: [unused('curl', 1, 12, 16)],
        output: '# uses: jq\njq .\n',
      },
      {
        // Found by the generator fuzzer (scripts/fuzz): reports were shifted by the indentation.
        name: 'location: an indented pragma line reports at the name itself',
        code: '\t# uses: jq curl\njq .\n',
        settings: withPragma,
        errors: [unused('curl', 1, 13, 17)],
        output: '\t# uses: jq\njq .\n',
      },
      {
        name: 'location: a pragma after a leading blank line reports on its own line',
        code: '\n# uses: jq curl\njq .\n',
        settings: withPragma,
        errors: [unused('curl', 2, 12, 16)],
        output: '\n# uses: jq\njq .\n',
      },
      {
        name: 'location: an indented pragma line in a CRLF file',
        code: '  # uses: jq curl\r\njq .\r\n',
        settings: withPragma,
        errors: [unused('curl', 1, 14, 18)],
        output: '  # uses: jq\r\njq .\r\n',
      },
      {
        name: 'a print-only trap behind a multi-wrapper chain is not incomplete usage',
        code: '# uses: jq\nsudo -u x env FOO=1 trap -p\n',
        settings: withPragma,
        errors: [unused('jq', 1, 9, 11)],
        output: 'sudo -u x env FOO=1 trap -p\n',
      },
      {
        name: 'criterion 1: each stale declaration reports once, in source order',
        code: '#!/bin/bash\n# uses: git\n# uses: make jq\njq .\n',
        settings: withPragma,
        errors: [unused('git', 2, 9, 12), unused('make', 3, 9, 13)],
        output: '#!/bin/bash\n# uses: jq\njq .\n',
      },
      {
        name: 'criterion 1: a name declared twice and never used reports at each declaration',
        code: '# uses: jq\n# uses: jq\necho hi\n',
        settings: withPragma,
        errors: [unused('jq', 1, 9, 11), unused('jq', 2, 9, 11)],
        // The two whole-line removals touch, so one pass applies only the first.
        output: '# uses: jq\necho hi\n',
      },
      {
        name: 'criterion 1: a declared builtin is never a used command',
        code: '# uses: cd\ncd /tmp\n',
        settings: withPragma,
        errors: [unused('cd', 1, 9, 11)],
        output: 'cd /tmp\n',
      },
      {
        name: 'criterion 1: a declared in-file function is never a used command',
        code: '# uses: log\nlog() { :; }\nlog hi\n',
        settings: withPragma,
        errors: [unused('log', 1, 9, 12)],
        output: 'log() { :; }\nlog hi\n',
      },
      {
        name: 'criterion 2: fixing # uses: jq curl when only jq is used yields # uses: jq',
        code: '#!/usr/bin/env bash\n# uses: jq curl\njq . f\n',
        settings: withPragma,
        errors: [unused('curl', 2, 12, 16)],
        output: '#!/usr/bin/env bash\n# uses: jq\njq . f\n',
      },
      {
        name: 'criterion 2: removing a first name keeps the rest of the line',
        code: '# uses: curl jq\njq .\n',
        settings: withPragma,
        errors: [unused('curl', 1, 9, 13)],
        output: '# uses: jq\njq .\n',
      },
      {
        name: 'criterion 2: when a line’s only name is unused, the line is removed entirely',
        code: '#!/bin/bash\n# uses: curl\n# uses: jq\njq .\n',
        settings: withPragma,
        errors: [unused('curl', 2, 9, 13)],
        output: '#!/bin/bash\n# uses: jq\njq .\n',
      },
      {
        name: 'criterion 2: when every name on a line is unused, one pass removes the first',
        code: '# uses: jq curl\necho hi\n',
        settings: withPragma,
        errors: [unused('jq', 1, 9, 11), unused('curl', 1, 12, 16)],
        // The two removals overlap; the next pass removes the line (see "fix to completion").
        output: '# uses: curl\necho hi\n',
      },
      {
        name: 'criterion 3: a convention without removeDeclaration reports with no fix',
        code: '# uses: jq curl\njq .\n',
        settings: { sh: { declarationConvention: pragmaWithoutHook } },
        errors: [unused('curl', 1, 12, 16)],
        output: null,
      },
      {
        name: 'criterion 3: a removeDeclaration that returns null reports with no fix',
        code: '# uses: jq curl\njq .\n',
        settings: { sh: { declarationConvention: pragmaDecliningRemoval } },
        errors: [unused('curl', 1, 12, 16)],
        output: null,
      },
      {
        name: 'complete usage: a genuinely unused name in a fully static file reports and fixes',
        code: '#!/bin/bash\n# uses: jq curl docker\ncurl -s x | jq .\necho done\n',
        settings: withPragma,
        errors: [unused('docker', 2, 17, 23)],
        output: '#!/bin/bash\n# uses: jq curl\ncurl -s x | jq .\necho done\n',
      },
      {
        name: 'complete usage: bash script.sh runs a named script, not unknown code',
        code: '# uses: jq\nbash script.sh\n',
        settings: withPragma,
        errors: [unused('jq', 1, 9, 11)],
        output: 'bash script.sh\n',
      },
      {
        name: 'complete usage: a shell by path running a named script is not unknown code',
        code: '# uses: jq\n/bin/bash -e script.sh\n',
        settings: withPragma,
        errors: [unused('jq', 1, 9, 11)],
        output: '/bin/bash -e script.sh\n',
      },
      {
        name: 'complete usage: a shell name as an argument without -c is not a command string',
        code: '# uses: jq\nxargs echo sh\n',
        settings: withPragma,
        errors: [unused('jq', 1, 9, 11)],
        output: 'xargs echo sh\n',
      },
      {
        name: 'complete usage: -c before the shell name is not passed to that shell',
        code: '# uses: jq\ngrep -c x f | xargs echo sh\n',
        settings: withPragma,
        errors: [unused('jq', 1, 9, 11)],
        output: 'grep -c x f | xargs echo sh\n',
      },
      {
        name: 'complete usage: a trap whose action is a function name is not incomplete usage',
        code: '# uses: jq\ncleanup() { :; }\ntrap cleanup EXIT\n',
        settings: withPragma,
        errors: [unused('jq', 1, 9, 11)],
        output: 'cleanup() { :; }\ntrap cleanup EXIT\n',
      },
      {
        name: "complete usage: trap's ignore and reset actions are not code strings",
        code: "# uses: jq\ntrap '' INT\ntrap - EXIT\ntrap -p\n",
        settings: withPragma,
        errors: [unused('jq', 1, 9, 11)],
        output: "trap '' INT\ntrap - EXIT\ntrap -p\n",
      },
      {
        name: 'argument use: only the complete text of an argument word is a use',
        code: '# uses: jq\necho jqfilter "jq-like"\n',
        settings: withPragma,
        errors: [unused('jq', 1, 9, 11)],
        output: 'echo jqfilter "jq-like"\n',
      },
      {
        name: 'basename: a declared path is not used by its bare basename',
        code: '# uses: ./bin/jq\njq . f\n',
        settings: withPragma,
        errors: [unused('./bin/jq', 1, 9, 17)],
        output: 'jq . f\n',
      },
      {
        name: 'criterion 5: without the option, with-retry is an ordinary static command',
        code: '# uses: jq\nwith-retry other-tool x\n',
        settings: withPragma,
        errors: [unused('jq', 1, 9, 11)],
        output: 'with-retry other-tool x\n',
      },
      {
        name: 'criterion 5: bats run is not a wrapper outside the bats dialect',
        code: '# uses: jq\nrun other-tool\n',
        settings: withPragma,
        errors: [unused('jq', 1, 9, 11)],
        output: 'run other-tool\n',
      },
      {
        name: 'criterion 6: emoji earlier in the header shift neither the report nor the fix',
        code: '# 🚀 deploy 🚀\n# uses: jq curl\njq .\n',
        settings: withPragma,
        errors: [unused('curl', 2, 12, 16)],
        output: '# 🚀 deploy 🚀\n# uses: jq\njq .\n',
      },
      {
        name: 'criterion 6: an unused CJK name is located in UTF-16 columns and removed',
        code: '# uses: 工具 jq\njq .\n',
        settings: withPragma,
        errors: [unused('工具', 1, 9, 11)],
        output: '# uses: jq\njq .\n',
      },
      {
        name: 'criterion 6: an unused name with an astral emoji is located and removed',
        code: '# uses: jq 🔧fix\njq .\n',
        settings: withPragma,
        // 🔧 is two UTF-16 code units, so the five-unit name ends at column 17.
        errors: [unused('🔧fix', 1, 12, 17)],
        output: '# uses: jq\njq .\n',
      },
      {
        name: 'criterion 6: an unused name with a combining mark is located and removed whole',
        code: '# uses: jq café\njq .\n',
        settings: withPragma,
        // e + U+0301 COMBINING ACUTE ACCENT: five code units, one of them the mark.
        errors: [unused('café', 1, 12, 17)],
        output: '# uses: jq\njq .\n',
      },
      {
        name: 'criterion 6: a used multibyte name survives the removal of its neighbour',
        code: '# uses: 工具 curl\n工具 x\n',
        settings: withPragma,
        errors: [unused('curl', 1, 12, 16)],
        output: '# uses: 工具\n工具 x\n',
      },
      {
        name: 'criterion 6: CRLF — removing one name keeps the line and its CRLF',
        code: '#!/bin/bash\r\n# uses: jq curl\r\njq .\r\n',
        settings: withPragma,
        errors: [unused('curl', 2, 12, 16)],
        output: '#!/bin/bash\r\n# uses: jq\r\njq .\r\n',
      },
      {
        name: 'criterion 6: CRLF — removing a line’s only name removes the line and its CRLF',
        code: '#!/bin/bash\r\n# uses: curl\r\n# uses: jq\r\njq .\r\n',
        settings: withPragma,
        errors: [unused('curl', 2, 9, 13)],
        output: '#!/bin/bash\r\n# uses: jq\r\njq .\r\n',
      },
      {
        name: 'criterion 6: CRLF with CJK in the shebang and an unused emoji name',
        code: '#!/bin/bash # 日本語\r\n# uses: 😀 jq\r\njq .\r\n',
        settings: withPragma,
        errors: [unused('😀', 2, 9, 11)],
        output: '#!/bin/bash # 日本語\r\n# uses: jq\r\njq .\r\n',
      },
    ],
  });

  describe('fix to completion (eslint --fix)', () => {
    /** Runs ESLint's multi-pass fix loop with the given rules and `commentPragma` bound. */
    function fixWithPragma(
      code: string,
      rules: LinterNS.RulesRecord = { 'sh/no-unused-declarations': 'error' },
      settings: {
        sh: { declarationConvention: typeof commentPragma; transparentWrappers?: string[] };
      } = withPragma,
      dialect: ShellDialect = 'bash',
    ): LinterNS.FixReport {
      return new Linter().verifyAndFix(
        code,
        {
          files: ['**/*.sh'],
          plugins: { sh: shPlugin },
          language: 'sh/sh',
          languageOptions: { dialect },
          settings,
          rules,
        },
        { filename: 'script.sh' },
      );
    }

    it.each([
      [
        'a locale-sensitive path',
        "# uses: sample-tool\nfind . -maxdepth 0 -exec ./$'\\u00e9'/sample-tool \\;\n",
      ],
      ['a dynamic command operand', '# uses: sample-tool\nfind . -exec "$tool" \\;\n'],
      [
        'a glob and multibyte CRLF header',
        '# 🎉 日本語 e\u0301\r\n# uses: 工具\r\nfind . -exec ./工具* \\;\r\n',
      ],
      [
        'an unresolved unset operand',
        '# uses: date stale\ndate() { :; }\nfn=date\nunset -f "$fn"\ndate\n',
      ],
    ])('keeps declarations when an argument could name a dependency: %s', (_, source) => {
      expect(fixWithPragma(source)).toEqual({ fixed: false, messages: [], output: source });
    });

    it('keeps only the declarations an argument with a known basename can match', () => {
      const body = 'find . -exec "$dir"/工具 \\;\r\n';
      const source = `# 🎉 日本語 e\u0301\r\n# uses: 工具 ./other/工具 stale\r\n${body}`;
      expect(fixWithPragma(source)).toEqual({
        fixed: true,
        messages: [],
        output: `# 🎉 日本語 e\u0301\r\n# uses: 工具 ./other/工具\r\n${body}`,
      });
    });

    it('reports unrelated declarations when the command directory varies', () => {
      const body = '"$dir"/tool\n';
      expect(fixWithPragma(`# uses: tool stale\n${body}`)).toEqual({
        fixed: true,
        messages: [],
        output: `# uses: tool\n${body}`,
      });
    });

    it('criterion 2: when all names on a line are unused, the line is removed entirely', () => {
      const result = fixWithPragma('#!/bin/bash\n# uses: jq curl\necho hi\n');
      expect(result.output).toBe('#!/bin/bash\necho hi\n');
      expect(result.messages).toEqual([]);
    });

    it('criterion 2: a stale name declared twice is removed from both lines', () => {
      const result = fixWithPragma('# uses: jq\n# uses: jq\necho hi\n');
      expect(result.output).toBe('echo hi\n');
      expect(result.messages).toEqual([]);
    });

    it.each([
      ['before the same-named function is defined', '# uses: date\ndate +%s\ndate() { :; }\n'],
      [
        'after a conditional same-named function definition',
        '# 🎉 日本語 e\u0301\n# uses: date\nif false; then date() { :; }; fi\ndate +%s\n',
      ],
      [
        'inside a function called before the same-named function is defined',
        '# uses: date\nclock() { date +%s; }\nclock\ndate() { :; }\n',
      ],
    ])('keeps an external dependency called %s', (_, source) => {
      expect(fixWithPragma(source)).toEqual({ fixed: false, messages: [], output: source });
    });

    it.each([
      ['a direct unset', 'unset -f date\n'],
      ['an unset inside a called function', 'remove() { builtin unset -f date; }\nremove\n'],
    ])('keeps the external dependency after %s removes its namesake', (_, removal) => {
      const body = `date() { printf 'function 🎉\\n'; }\nfn=date\n${removal}date -u +%Z\n`;
      const result = fixWithPragma(`# uses: date stale\n${body}`);
      expect(result).toEqual({ fixed: true, messages: [], output: `# uses: date\n${body}` });
    });

    it.each([
      ['zsh', 'disable -f date', 'UTC\n', '# uses: date\n'],
      ['bash', 'unset -v fn', '🎉 function\n', ''],
      ['zsh', 'disable -f', '🎉 function\n', ''],
      ['zsh', 'disable -f --', '🎉 function\n', ''],
    ] as const)(
      'tracks the external dependency in %s after %s',
      (dialect, command, stdout, pragma) => {
        const body = `date() { printf '🎉 function\\n'; }\nfn=date\n${command}\ndate -u +%Z\n`;
        const source = `# uses: date stale\n${body}`;
        const run = spawnSync(dialect, [dialect === 'zsh' ? '-fc' : '-c', source], {
          encoding: 'utf8',
        });
        const error = run.error as NodeJS.ErrnoException | undefined;
        if (dialect !== 'zsh' || error?.code !== 'ENOENT') {
          expect(run.status, run.stderr).toBe(0);
          expect(run.stdout).toBe(stdout);
        }
        const result = fixWithPragma(source, undefined, withPragma, dialect);
        expect(result).toEqual({ fixed: true, messages: [], output: pragma + body });
      },
    );

    it('criterion 6: CRLF — an all-unused line goes with its CRLF', () => {
      const result = fixWithPragma('#!/bin/bash\r\n# uses: jq curl\r\necho hi\r\n');
      expect(result.output).toBe('#!/bin/bash\r\necho hi\r\n');
      expect(result.messages).toEqual([]);
    });

    it('criterion 6: multibyte — an all-unused line of CJK, emoji and combining names goes', () => {
      const result = fixWithPragma('# uses: 工具 😀 café\necho "日本語 é"\n');
      expect(result.output).toBe('echo "日本語 é"\n');
      expect(result.messages).toEqual([]);
    });

    it('criterion 3: without removeDeclaration, --fix leaves the file unchanged', () => {
      const result = new Linter().verifyAndFix(
        '# uses: jq curl\njq .\n',
        {
          files: ['**/*.sh'],
          plugins: { sh: shPlugin },
          language: 'sh/sh',
          settings: { sh: { declarationConvention: pragmaWithoutHook } },
          rules: { 'sh/no-unused-declarations': 'error' },
        },
        { filename: 'script.sh' },
      );
      expect(result.fixed).toBe(false);
      expect(result.output).toBe('# uses: jq curl\njq .\n');
      expect(result.messages.map(({ messageId }) => messageId)).toEqual(['unusedDeclaration']);
    });

    it('agrees with sh/no-undeclared-commands: after --fix, neither rule reports', () => {
      // Both rules read the same project fact, so both see `curl` used through it.
      const result = fixWithPragma(
        '#!/usr/bin/env bash\n# uses: jq curl git with-retry sudo\n# uses: make\nwith-retry curl x | jq .\nsudo -u ops git pull\n',
        {
          'sh/no-unused-declarations': 'error',
          'sh/no-undeclared-commands': 'error',
        },
        { sh: { ...withPragma.sh, transparentWrappers: ['with-retry'] } },
      );
      expect(result.output).toBe(
        '#!/usr/bin/env bash\n# uses: jq curl git with-retry sudo\nwith-retry curl x | jq .\nsudo -u ops git pull\n',
      );
      expect(result.messages).toEqual([]);
    });
  });

  describe('configuration', () => {
    it('the rule is fixable', () => {
      expect(noUnusedDeclarations.meta.fixable).toBe('code');
    });

    it('the rule has no declarationConvention option; conventions bind through settings', () => {
      // A cloneable stand-in, so the schema (not structuredClone) is what rejects it.
      expect(() =>
        verifyShell('curl x\n', {
          rules: {
            'sh/no-unused-declarations': ['error', { declarationConvention: {} }],
          },
        }),
      ).toThrow(/should NOT have more than 0 items/u);
    });

    it('a settings value that is not a convention stops linting with a named error', () => {
      expect(() =>
        new Linter().verify(
          '# uses: jq\n',
          {
            files: ['**/*.sh'],
            plugins: { sh: shPlugin },
            language: 'sh/sh',
            settings: { sh: { declarationConvention: 'uses' } },
            rules: { 'sh/no-unused-declarations': 'error' },
          },
          { filename: 'script.sh' },
        ),
      ).toThrow(/settings\.sh\.declarationConvention/u);
    });
  });
});
