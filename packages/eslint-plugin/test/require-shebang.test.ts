/**
 * `sh/require-shebang` fixtures, one named group per acceptance criterion of
 * issue #91. Every expected output, message id, and location below is written
 * from the issue's wording, not captured from the rule.
 *
 * @see https://github.com/mike-north/eslint-sh/issues/91
 * @see https://man7.org/linux/man-pages/man2/execve.2.html — "Interpreter scripts" (the `#!` line)
 * @see https://www.gnu.org/software/coreutils/manual/html_node/env-invocation.html — `env -S`, `-u`, `NAME=value`
 */
import { Linter } from 'eslint';
import type { RuleTester } from 'eslint';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import shPlugin from '../src/index.js';
import type { ShellDialect } from '../src/language/shell-language-options.js';
import { requireShebang } from '../src/rules/require-shebang.js';
import { verifyShell } from './helpers.js';
import { runShellRuleTests, type ShellInvalidTestCase } from './rule-tester.js';

/** The interpreters criterion 2 lists as recognized. */
const RECOGNIZED = ['bash', 'sh', 'dash', 'ksh', 'mksh', 'zsh', 'bats'] as const;

/** The four spellings criterion 2 accepts for each recognized interpreter. */
function acceptedSpellings(shell: string): string[] {
  return [
    `#!/bin/${shell}`,
    `#!/usr/local/bin/${shell}`,
    `#!/usr/bin/env ${shell}`,
    `#!/usr/bin/env -S ${shell} -e`,
  ];
}

/** A `missingShebang` report spanning line 1 (columns are 1-based in RuleTester). */
function missingAt(endColumn: number, shebang = '#!/usr/bin/env bash'): RuleTester.TestCaseError {
  return {
    messageId: 'missingShebang',
    data: { shebang },
    line: 1,
    column: 1,
    endLine: 1,
    endColumn,
  };
}

describe('criterion 1: missing shebang', () => {
  runShellRuleTests('require-shebang', requireShebang, {
    valid: [],
    invalid: [
      {
        name: 'a file starting with a command reports once at line 1',
        code: 'echo hi\necho bye\n',
        output: '#!/usr/bin/env bash\necho hi\necho bye\n',
        errors: [missingAt(8)],
      },
      {
        name: 'a leading ordinary comment is not a shebang',
        code: '# setup script\necho hi\n',
        output: '#!/usr/bin/env bash\n# setup script\necho hi\n',
        errors: [missingAt(15)],
      },
      {
        name: 'a shebang on line 2 does not count',
        code: '\n#!/bin/bash\necho hi\n',
        output: '#!/usr/bin/env bash\n\n#!/bin/bash\necho hi\n',
        errors: [missingAt(1)],
      },
      {
        name: 'whitespace before #! means line 1 does not start with #!',
        code: ' #!/bin/bash\necho hi\n',
        output: '#!/usr/bin/env bash\n #!/bin/bash\necho hi\n',
        errors: [missingAt(13)],
      },
    ],
  });
});

describe('criterion 2: unrecognized interpreter', () => {
  runShellRuleTests('require-shebang', requireShebang, {
    valid: [
      ...RECOGNIZED.flatMap((shell) =>
        acceptedSpellings(shell).map((shebang) => ({
          name: `accepts ${shebang}`,
          code: `${shebang}\necho hi\n`,
        })),
      ),
      { name: 'whitespace after #!', code: '#! /bin/bash\necho hi\n' },
      { name: 'interpreter arguments', code: '#!/bin/bash -euo pipefail\necho hi\n' },
      {
        name: 'env split-string with an assignment',
        code: '#!/usr/bin/env -S LC_ALL=C bash\necho hi\n',
      },
      { name: 'env split-string with a flag', code: '#!/usr/bin/env -S -i bash\necho hi\n' },
      { name: 'env split-string with --', code: '#!/usr/bin/env -S -- bash\necho hi\n' },
      { name: 'env with an absolute command', code: '#!/usr/bin/env /bin/bash\necho hi\n' },
      { name: 'env at a location other than /usr/bin', code: '#!/bin/env bash\necho hi\n' },
      { name: 'env -S glued to its command', code: '#!/usr/bin/env -Sbash -e\necho hi\n' },
      { name: 'trailing whitespace', code: '#!/bin/bash   \necho hi\n' },
    ],
    invalid: [
      {
        name: 'env without split-string receives bash -e as a single kernel argument',
        code: '#!/usr/bin/env bash -e\nprintf ok\n',
        output: null,
        errors: [{ messageId: 'unrecognizedInterpreter' }],
      },
      {
        name: 'env needs split-string to separate a flag from the shell name',
        code: '#!/usr/bin/env -i bash\nprintf ok\n',
        output: null,
        errors: [{ messageId: 'unrecognizedInterpreter' }],
      },
      {
        name: 'the issue example: #!/usr/bin/python3',
        code: '#!/usr/bin/python3\necho hi\n',
        output: null,
        errors: [
          {
            messageId: 'unrecognizedInterpreter',
            data: { shebang: '#!/usr/bin/python3' },
            line: 1,
            column: 1,
            endLine: 1,
            endColumn: 19,
          },
        ],
      },
      {
        // The message names env generically: any absolute-path env is accepted, not only /usr/bin/env.
        name: 'the message text offers an absolute path or any env',
        code: '#!/usr/bin/perl\necho hi\n',
        output: null,
        errors: [
          {
            message:
              "The shebang '#!/usr/bin/perl' does not run a recognized shell. Name bash, sh, dash, ksh, mksh, zsh or bats by absolute path, or through env (such as /usr/bin/env).",
          },
        ],
      },
      {
        name: 'env running a non-shell',
        code: '#!/usr/bin/env node\necho hi\n',
        output: null,
        errors: [
          { messageId: 'unrecognizedInterpreter', data: { shebang: '#!/usr/bin/env node' } },
        ],
      },
      {
        name: 'env -S running a non-shell',
        code: '#!/usr/bin/env -S python3 -u\necho hi\n',
        output: null,
        errors: [{ messageId: 'unrecognizedInterpreter' }],
      },
      {
        name: 'env -u consumes its argument, so the command is the next word',
        code: '#!/usr/bin/env -S -u bash python3\necho hi\n',
        output: null,
        errors: [{ messageId: 'unrecognizedInterpreter' }],
      },
      {
        name: 'env with no command',
        code: '#!/usr/bin/env\necho hi\n',
        output: null,
        errors: [{ messageId: 'unrecognizedInterpreter' }],
      },
      {
        name: 'a bare #! with no interpreter',
        code: '#!\necho hi\n',
        output: null,
        errors: [{ messageId: 'unrecognizedInterpreter', data: { shebang: '#!' } }],
      },
      {
        name: 'a relative interpreter path is neither absolute nor via env',
        code: '#!bash\necho hi\n',
        output: null,
        errors: [{ messageId: 'unrecognizedInterpreter' }],
      },
      {
        name: 'env itself named by a relative path',
        code: '#!env bash\necho hi\n',
        output: null,
        errors: [{ messageId: 'unrecognizedInterpreter' }],
      },
      {
        name: 'a recognized name as a prefix of another binary',
        code: '#!/bin/bashful\necho hi\n',
        output: null,
        errors: [{ messageId: 'unrecognizedInterpreter' }],
      },
    ],
  });
});

describe('criterion 3: no dialect check', () => {
  runShellRuleTests('require-shebang', requireShebang, {
    valid: [
      {
        name: "#!/bin/sh under dialect: 'bash' stays clean",
        code: '#!/bin/sh\necho hi\n',
        languageOptions: { dialect: 'bash' },
      },
      {
        name: "#!/bin/bash under dialect: 'posix' stays clean",
        code: '#!/bin/bash\necho hi\n',
        languageOptions: { dialect: 'posix' },
      },
      {
        name: "#!/usr/bin/env zsh under dialect: 'mksh' stays clean",
        code: '#!/usr/bin/env zsh\necho hi\n',
        languageOptions: { dialect: 'mksh' },
      },
      {
        name: "#!/usr/bin/env dash under dialect: 'bats' stays clean",
        code: '#!/usr/bin/env dash\necho hi\n',
        languageOptions: { dialect: 'bats' },
      },
    ],
    invalid: [],
  });

  it('points the docs page at shebang-matches-dialect for dialect mismatches', () => {
    const docsPage = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'rules', 'require-shebang.md'),
      'utf8',
    );
    expect(docsPage).toContain('shebang-matches-dialect');
  });
});

describe('criterion 4: autofix from the configured dialect and style', () => {
  /** Criterion 4's dialect → interpreter table. */
  const shellFor: Record<ShellDialect, string> = {
    bash: 'bash',
    posix: 'sh',
    mksh: 'mksh',
    zsh: 'zsh',
    bats: 'bats',
  };
  const dialects = Object.keys(shellFor) as ShellDialect[];

  runShellRuleTests('require-shebang', requireShebang, {
    valid: [],
    invalid: [
      ...dialects.map((dialect): ShellInvalidTestCase => ({
        name: `dialect ${dialect}, default style (env)`,
        code: 'echo hi\n',
        languageOptions: { dialect },
        output: `#!/usr/bin/env ${shellFor[dialect]}\necho hi\n`,
        errors: [missingAt(8, `#!/usr/bin/env ${shellFor[dialect]}`)],
      })),
      ...dialects.map((dialect): ShellInvalidTestCase => ({
        name: `dialect ${dialect}, style: 'env'`,
        code: 'echo hi\n',
        languageOptions: { dialect },
        options: [{ style: 'env' }],
        output: `#!/usr/bin/env ${shellFor[dialect]}\necho hi\n`,
        errors: [missingAt(8, `#!/usr/bin/env ${shellFor[dialect]}`)],
      })),
      ...dialects.map((dialect): ShellInvalidTestCase => ({
        name: `dialect ${dialect}, style: 'absolute'`,
        code: 'echo hi\n',
        languageOptions: { dialect },
        options: [{ style: 'absolute' }],
        output: `#!/bin/${shellFor[dialect]}\necho hi\n`,
        errors: [missingAt(8, `#!/bin/${shellFor[dialect]}`)],
      })),
      {
        name: 'no dialect configured fixes to bash (the dialect default)',
        code: 'echo hi\n',
        options: [{}],
        output: '#!/usr/bin/env bash\necho hi\n',
        errors: [missingAt(8)],
      },
      {
        name: 'a CRLF file gets an LF-terminated interpreter line',
        code: 'echo hi\r\n',
        output: '#!/usr/bin/env bash\necho hi\r\n',
        errors: [missingAt(8)],
      },
      {
        name: 'unrecognizedInterpreter is never fixed, whatever the style',
        code: '#!/usr/bin/python3\necho hi\n',
        options: [{ style: 'absolute' }],
        output: null,
        errors: [{ messageId: 'unrecognizedInterpreter' }],
      },
    ],
  });
});

describe('criterion 4: autofix keeps multibyte content intact', () => {
  runShellRuleTests('require-shebang', requireShebang, {
    valid: [
      { name: 'shebang followed by emoji', code: '#!/usr/bin/env bash\necho "🎉"\n' },
      { name: 'CJK in interpreter arguments', code: '#!/bin/bash -e\necho "日本語"\n' },
    ],
    invalid: [
      {
        // 'echo "🎉"' is 9 UTF-16 code units: the emoji is a surrogate pair.
        name: 'emoji on line 1',
        code: 'echo "🎉"\necho done\n',
        output: '#!/usr/bin/env bash\necho "🎉"\necho done\n',
        errors: [missingAt(10)],
      },
      {
        // 'echo "日本語"' is 10 UTF-16 code units.
        name: 'CJK on line 1',
        code: 'echo "日本語"\n',
        output: '#!/usr/bin/env bash\necho "日本語"\n',
        errors: [missingAt(11)],
      },
      {
        // 'echo "e\u0301"' is 9 UTF-16 code units: base letter plus combining acute.
        name: 'a combining mark on line 1',
        code: 'echo "e\u0301"\n',
        output: '#!/usr/bin/env bash\necho "e\u0301"\n',
        errors: [missingAt(10)],
      },
      {
        name: 'a multibyte comment as the whole first line',
        code: '# 🎉 日本語 e\u0301\necho hi\n',
        options: [{ style: 'absolute' }],
        languageOptions: { dialect: 'zsh' },
        output: '#!/bin/zsh\n# 🎉 日本語 e\u0301\necho hi\n',
        // '# 🎉 日本語 e\u0301' = 2 + 2 + 1 + 3 + 1 + 2 = 11 UTF-16 code units.
        errors: [missingAt(12, '#!/bin/zsh')],
      },
      {
        name: 'multibyte text in an unrecognized shebang is reported verbatim',
        code: '#!/usr/bin/env python3 # 🎉 日本語\necho hi\n',
        output: null,
        errors: [
          {
            messageId: 'unrecognizedInterpreter',
            data: { shebang: '#!/usr/bin/env python3 # 🎉 日本語' },
          },
        ],
      },
    ],
  });
});

describe('criterion 5: byte order mark and empty files', () => {
  runShellRuleTests('require-shebang', requireShebang, {
    valid: [
      { name: 'a UTF-8 BOM before #!/bin/bash', code: '\uFEFF#!/bin/bash\necho hi\n' },
      { name: 'a UTF-8 BOM before #!/usr/bin/env sh', code: '\uFEFF#!/usr/bin/env sh\necho hi\n' },
    ],
    invalid: [
      {
        name: 'an empty file reports, and the fix is exactly the shebang line plus a newline',
        code: '',
        output: '#!/usr/bin/env bash\n',
        errors: [missingAt(1)],
      },
      {
        name: 'an empty file under posix with style: absolute',
        code: '',
        options: [{ style: 'absolute' }],
        languageOptions: { dialect: 'posix' },
        output: '#!/bin/sh\n',
        errors: [missingAt(1, '#!/bin/sh')],
      },
      {
        name: 'the autofix replaces a BOM with a shebang at byte zero',
        code: '\uFEFFecho "🎉"\n',
        output: '#!/usr/bin/env bash\necho "🎉"\n',
        errors: [missingAt(10)],
      },
      {
        name: 'a BOM before an unrecognized shebang still reports it',
        code: '\uFEFF#!/usr/bin/python3\necho hi\n',
        output: null,
        errors: [{ messageId: 'unrecognizedInterpreter', data: { shebang: '#!/usr/bin/python3' } }],
      },
    ],
  });
});

describe.skipIf(process.platform !== 'linux')('direct execution after shebang autofix', () => {
  it.each(['', '#!/usr/bin/env bash\n'])(
    'shebang autofix and strict-mode suggestion keep a CRLF body executable with header %j',
    (header) => {
      const body = 'printf "%s" "foo 🎉" # end\r\n';
      const result = new Linter().verifyAndFix(
        header + body,
        {
          files: ['**/*.sh'],
          plugins: { sh: shPlugin },
          language: 'sh/sh',
          rules: { 'sh/require-shebang': 'error', 'sh/require-strict-mode': 'error' },
        },
        { filename: 'script.sh' },
      );
      expect(result.output).toBe('#!/usr/bin/env bash\n' + body);
      const edit = result.messages[0]?.suggestions?.[0]?.fix;
      if (edit === undefined) throw new Error('Expected the strict-mode suggestion');
      const edited =
        result.output.slice(0, edit.range[0]) + edit.text + result.output.slice(edit.range[1]);
      const dir = mkdtempSync(join(tmpdir(), 'strict-shebang-'));
      try {
        const path = join(dir, 'script.sh');
        writeFileSync(path, edited, { mode: 0o700 });
        const execution = spawnSync(
          process.execPath,
          ['-e', 'process.execve(process.argv[1], [process.argv[1]], process.env)', path],
          { encoding: 'utf8' },
        );
        expect(edited.startsWith('#!/usr/bin/env bash\nset -euo pipefail #\r\n')).toBe(true);
        expect(edited.endsWith(body)).toBe(true);
        expect(execution.status, execution.stderr).toBe(0);
        expect(execution.stderr).toBe('');
        expect(execution.stdout).toBe('foo 🎉');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  it.each([
    ['a CRLF file', '', '\r\n'],
    ['a BOM-prefixed file', '\uFEFF', '\n'],
  ])('executes %s with its inserted shebang', (_, prefix, lineBreak) => {
    const text = `printf '%s' '🎉 日本語 e\u0301' # end${lineBreak}`;
    const result = new Linter().verifyAndFix(
      prefix + text,
      {
        files: ['**/*.sh'],
        plugins: { sh: shPlugin },
        language: 'sh/sh',
        rules: { 'sh/require-shebang': 'error' },
      },
      { filename: 'script.sh' },
    );
    const dir = mkdtempSync(join(tmpdir(), 'fixed-shebang-'));
    try {
      const path = join(dir, 'script.sh');
      writeFileSync(path, result.output, { mode: 0o700 });
      const execution = spawnSync(
        process.execPath,
        ['-e', 'process.execve(process.argv[1], [process.argv[1]], process.env)', path],
        { encoding: 'utf8' },
      );
      expect(result.messages).toEqual([]);
      expect(execution.error).toBeUndefined();
      expect(execution.status, execution.stderr).toBe(0);
      expect(execution.stderr).toBe('');
      expect(execution.stdout).toBe('🎉 日本語 e\u0301');
      expect(result.output).toBe(`#!/usr/bin/env bash\n${text}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('criterion 6: options schema', () => {
  /** Lints a clean file with `sh/require-shebang` configured as `ruleConfig`. */
  function lintWith(ruleConfig: unknown): unknown {
    return verifyShell('#!/bin/bash\necho hi\n', { rules: { 'sh/require-shebang': ruleConfig } });
  }

  it('accepts no options, an empty object, and each style', () => {
    expect(lintWith('error')).toEqual([]);
    expect(lintWith(['error', {}])).toEqual([]);
    expect(lintWith(['error', { style: 'env' }])).toEqual([]);
    expect(lintWith(['error', { style: 'absolute' }])).toEqual([]);
  });

  it('rejects an unknown option key', () => {
    expect(() => lintWith(['error', { interpreter: 'bash' }])).toThrow(
      /Key "sh\/require-shebang"/u,
    );
  });

  it('rejects a style outside env | absolute', () => {
    expect(() => lintWith(['error', { style: 'relative' }])).toThrow(/Key "sh\/require-shebang"/u);
  });

  it('rejects options that are not an object', () => {
    expect(() => lintWith(['error', 'env'])).toThrow(/Key "sh\/require-shebang"/u);
  });

  it('rejects a second options entry', () => {
    expect(() => lintWith(['error', { style: 'env' }, { style: 'absolute' }])).toThrow(
      /Key "sh\/require-shebang"/u,
    );
  });
});
