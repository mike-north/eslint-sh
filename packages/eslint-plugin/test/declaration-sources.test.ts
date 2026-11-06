/**
 * Where a declaration lives, and which file is being linted
 * (https://github.com/mike-north/eslint-sh/issues/204).
 *
 * A `DeclaredCommand` is one of three named kinds, and `kind` is required:
 * written in the script (`'script'`, with a `range`), in another file
 * (`'file'`, with a `path` and optional `line`), or in a described source
 * (`'described'`, with a `description`, for a source that can only be described
 * in words). `sh/no-unused-declarations` reports
 * each kind accordingly, `declaredCommands` receives the `LintedFile` it is
 * asked about, and `readDeclaredCommands` is the one checked path every rule
 * reads declarations through.
 *
 * Each case runs the real rules through ESLint's `Linter`, with the
 * convention bound in `settings.sh.declarationConvention`. Expected
 * positions are counted by hand from the fixture text: 1-based UTF-16
 * columns, `endColumn` exclusive. A report about an out-of-script
 * declaration is a point at line 1, column 1 with no end, and carries no fix.
 *
 * The sidecar conventions in `docs/examples/`, real files on disk, and
 * `eslint --cache` are covered in `./sidecar-conventions.test.ts`.
 */
import type { Linter as LinterNS } from 'eslint';
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Linter } from 'eslint';
import shPlugin, {
  commentPragma,
  defineShellRule,
  readDeclaredCommands,
  resolveDeclarationConvention,
} from '../src/index.js';
import type { DeclarationConvention, DeclaredCommand, LintedFile } from '../src/index.js';

/** ESLint's own CLI entry point, for the bulk-suppressions flow. */
const eslintBin = join(
  dirname(createRequire(import.meta.url).resolve('eslint/package.json')),
  'bin',
  'eslint.js',
);

/** The built plugin a real config file loads (`pnpm build` produces it). */
const builtPlugin = fileURLToPath(new URL('../dist/index.js', import.meta.url));
if (!existsSync(builtPlugin)) {
  throw new Error(`${builtPlugin} is missing: run pnpm build first.`);
}

/** The message the rule gives an in-script declaration, unchanged by issue #204. */
function inScriptMessage(command: string): string {
  return `'${command}' is declared but never used. Remove the declaration so the script's stated dependencies match what it runs.`;
}

/** The message the rule gives a declaration in another file or a described source; it names the source once. */
function outOfScriptMessage(command: string, source: string): string {
  return `'${command}' is declared in ${source} but this script never uses it. Remove it there so the script's stated dependencies match what it runs.`;
}

/** The fields of a lint message these tests assert, with absent ones left `undefined`. */
function summarize(message: LinterNS.LintMessage) {
  return {
    ruleId: message.ruleId,
    messageId: message.messageId,
    message: message.message,
    line: message.line,
    column: message.column,
    endLine: message.endLine,
    endColumn: message.endColumn,
    fix: message.fix,
  };
}

/** A flat config that binds `convention` and enables `rules` for `**\/*.sh`. */
function configFor(
  convention: unknown,
  rules: LinterNS.RulesRecord = { 'sh/no-unused-declarations': 'error' },
): LinterNS.Config[] {
  return [
    {
      files: ['**/*.sh'],
      plugins: { sh: shPlugin },
      language: 'sh/sh',
      settings: { sh: { declarationConvention: convention } },
      rules,
    },
  ];
}

/** Lints `code` as `script.sh` and returns the summarized messages. */
function lint(code: string, convention: unknown, rules?: LinterNS.RulesRecord) {
  return new Linter()
    .verify(code, configFor(convention, rules), { filename: 'script.sh' })
    .map(summarize);
}

/** A convention that returns `declarations` for every file, whatever it holds. */
function fixed(declarations: readonly DeclaredCommand[]): DeclarationConvention {
  return { declaredCommands: () => [...declarations] };
}

describe('script declarations keep their exact location, message and fix', () => {
  // Line 2 is `# uses: 日本 😀 jq`. Line 1 (`#!/bin/sh` + CRLF) is offsets 0..10, so line 2
  // starts at 11; `# uses: ` is 8 units, so `日本` is [19, 21), `😀` (a surrogate pair) is
  // [22, 24) and `jq` is [25, 27). Columns are those offsets minus 11, plus 1.
  const crlfMultibyte = '#!/bin/sh\r\n# uses: 日本 😀 jq\r\njq .\r\n';
  const expected = [
    {
      ruleId: 'sh/no-unused-declarations',
      messageId: 'unusedDeclaration',
      message: inScriptMessage('日本'),
      line: 2,
      column: 9,
      endLine: 2,
      endColumn: 11,
      // The name and the space up to the next name.
      fix: { range: [19, 22], text: '' },
    },
    {
      ruleId: 'sh/no-unused-declarations',
      messageId: 'unusedDeclaration',
      message: inScriptMessage('😀'),
      line: 2,
      column: 12,
      endLine: 2,
      endColumn: 14,
      fix: { range: [22, 25], text: '' },
    },
  ];

  it("commentPragma's kind: 'script' declarations report as before, on a CRLF multibyte script", () => {
    expect(lint(crlfMultibyte, commentPragma)).toEqual(expected);
  });

  it('eslint --fix removes the stale names and keeps the CRLF line endings', () => {
    const result = new Linter().verifyAndFix(crlfMultibyte, configFor(commentPragma), {
      filename: 'script.sh',
    });
    expect(result.output).toBe('#!/bin/sh\r\n# uses: jq\r\njq .\r\n');
    expect(result.messages).toEqual([]);
  });

  it('a used script declaration reports nothing', () => {
    expect(lint('# uses: 日本\n日本 "😀"\n', commentPragma)).toEqual([]);
  });
});

describe('file declarations name their file and line, sit at the file start, and have no fix', () => {
  const sidecar = fixed([
    { kind: 'file', name: 'jq', path: 'tools/deploy.commands', line: 1 },
    { kind: 'file', name: 'git', path: 'tools/deploy.commands', line: 2 },
    { kind: 'file', name: 'curl', path: 'tools/shared.commands' },
    { kind: 'file', name: 'sed', path: 'ツール/日本.commands', line: 7 },
    { kind: 'file', name: 'awk', path: '/etc/tools/base.commands', line: 2 },
  ]);

  it('reports an unused one with path:line, or path alone when the line is unknown', () => {
    expect(lint('#!/bin/sh\njq . f\n', sidecar)).toEqual([
      {
        ruleId: 'sh/no-unused-declarations',
        messageId: 'unusedFileDeclaration',
        message: outOfScriptMessage('git', 'tools/deploy.commands:2'),
        line: 1,
        column: 1,
        endLine: undefined,
        endColumn: undefined,
        fix: undefined,
      },
      {
        ruleId: 'sh/no-unused-declarations',
        messageId: 'unusedFileDeclaration',
        message: outOfScriptMessage('curl', 'tools/shared.commands'),
        line: 1,
        column: 1,
        endLine: undefined,
        endColumn: undefined,
        fix: undefined,
      },
      {
        ruleId: 'sh/no-unused-declarations',
        messageId: 'unusedFileDeclaration',
        message: outOfScriptMessage('sed', 'ツール/日本.commands:7'),
        line: 1,
        column: 1,
        endLine: undefined,
        endColumn: undefined,
        fix: undefined,
      },
      {
        ruleId: 'sh/no-unused-declarations',
        messageId: 'unusedFileDeclaration',
        // An absolute path is named as given.
        message: outOfScriptMessage('awk', '/etc/tools/base.commands:2'),
        line: 1,
        column: 1,
        endLine: undefined,
        endColumn: undefined,
        fix: undefined,
      },
    ]);
  });

  it('a used one reports nothing, on a CRLF multibyte script too', () => {
    expect(
      lint('jq . "日本語 😀"\r\ngit log\r\ncurl x\r\nsed -n 1p\r\nawk 1\r\n', sidecar),
    ).toEqual([]);
  });

  it('eslint --fix leaves the script unchanged', () => {
    const code = '#!/bin/sh\njq . f\n';
    const result = new Linter().verifyAndFix(code, configFor(sidecar), { filename: 'script.sh' });
    expect(result.fixed).toBe(false);
    expect(result.output).toBe(code);
    expect(result.messages.map(({ messageId }) => messageId)).toEqual([
      'unusedFileDeclaration',
      'unusedFileDeclaration',
      'unusedFileDeclaration',
      'unusedFileDeclaration',
    ]);
  });
});

describe('declarations from a described source name it, sit at the file start, and have no fix', () => {
  const configured = fixed([
    { kind: 'described', name: 'git', description: 'the `web` image list in eslint.config.js' },
    { kind: 'described', name: 'jq', description: 'the `web` image list in eslint.config.js' },
    { kind: 'described', name: 'yq', description: 'the tool registry snapshot of 2026-11-01' },
  ]);

  it('reports an unused one with its description', () => {
    expect(lint('jq .\n', configured)).toEqual([
      {
        ruleId: 'sh/no-unused-declarations',
        messageId: 'unusedDescribedDeclaration',
        message: outOfScriptMessage('git', 'the `web` image list in eslint.config.js'),
        line: 1,
        column: 1,
        endLine: undefined,
        endColumn: undefined,
        fix: undefined,
      },
      {
        ruleId: 'sh/no-unused-declarations',
        messageId: 'unusedDescribedDeclaration',
        message: outOfScriptMessage('yq', 'the tool registry snapshot of 2026-11-01'),
        line: 1,
        column: 1,
        endLine: undefined,
        endColumn: undefined,
        fix: undefined,
      },
    ]);
  });

  it('a used one reports nothing', () => {
    expect(lint('git log | jq . | yq .\n', configured)).toEqual([]);
  });
});

describe('one convention may mix kinds', () => {
  /** In-script `# uses:` names, plus one sidecar name and one described, with a recording hook. */
  function mixed(hookCalls: DeclaredCommand[]): DeclarationConvention {
    return {
      declaredCommands: (sourceCode, file) => [
        ...commentPragma.declaredCommands(sourceCode, file),
        { kind: 'file', name: 'git', path: 'script.commands', line: 4 },
        { kind: 'described', name: 'make', description: 'the shared tool list' },
      ],
      removeDeclaration(sourceCode, declared, fixer) {
        hookCalls.push(declared);
        return commentPragma.removeDeclaration(sourceCode, declared, fixer);
      },
    };
  }

  it('reports each kind its own way, and only ever hands the edit hook a script declaration', () => {
    const hookCalls: DeclaredCommand[] = [];
    // `# uses: tar` is line 1, offsets [8, 11); the whole line, with its `\n`, is [0, 12).
    expect(lint('# uses: tar\necho hi\n', mixed(hookCalls))).toEqual([
      {
        ruleId: 'sh/no-unused-declarations',
        messageId: 'unusedFileDeclaration',
        message: outOfScriptMessage('git', 'script.commands:4'),
        line: 1,
        column: 1,
        endLine: undefined,
        endColumn: undefined,
        fix: undefined,
      },
      {
        ruleId: 'sh/no-unused-declarations',
        messageId: 'unusedDescribedDeclaration',
        message: outOfScriptMessage('make', 'the shared tool list'),
        line: 1,
        column: 1,
        endLine: undefined,
        endColumn: undefined,
        fix: undefined,
      },
      {
        ruleId: 'sh/no-unused-declarations',
        messageId: 'unusedDeclaration',
        message: inScriptMessage('tar'),
        line: 1,
        column: 9,
        endLine: 1,
        endColumn: 12,
        fix: { range: [0, 12], text: '' },
      },
    ]);
    expect(hookCalls).toEqual([{ kind: 'script', name: 'tar', range: [8, 11] }]);
  });

  it('sh/no-undeclared-commands counts every kind as declared', () => {
    const rules = { 'sh/no-undeclared-commands': 'error' } as const;
    // tar (script), git (file) and make (described) are declared; curl is not.
    expect(lint('# uses: tar\ntar -x\ngit log\nmake\ncurl x\n', mixed([]), rules)).toEqual([
      {
        ruleId: 'sh/no-undeclared-commands',
        messageId: 'undeclaredCommand',
        message:
          "'curl' is used but not declared. Declare it with the project's declaration convention.",
        line: 5,
        column: 1,
        endLine: 5,
        endColumn: 5,
        fix: undefined,
      },
    ]);
  });
});

describe('the convention is told which file it is reading', () => {
  /** A convention that records each `file` it receives and declares nothing. */
  function recording(seen: LintedFile[]): DeclarationConvention {
    return {
      declaredCommands(_sourceCode, file) {
        seen.push(file);
        return [];
      },
    };
  }

  const bothRules = {
    'sh/no-undeclared-commands': 'error',
    'sh/no-unused-declarations': 'error',
  } as const;

  it("receives the linted file's name, its file on disk, and ESLint's cwd, as a frozen copy", () => {
    const seen: LintedFile[] = [];
    new Linter({ cwd: '/work/project' }).verify(
      'echo hi\n',
      configFor(recording(seen), bothRules),
      {
        filename: '/work/project/scripts/deploy.sh',
      },
    );
    const expected = {
      filename: '/work/project/scripts/deploy.sh',
      physicalFilename: '/work/project/scripts/deploy.sh',
      cwd: '/work/project',
    };
    // Once per file for each rule that reads the convention.
    expect(seen).toEqual([expected, expected]);
    for (const file of seen) {
      expect(Object.isFrozen(file)).toBe(true);
      expect(Object.keys(file).sort()).toEqual(['cwd', 'filename', 'physicalFilename']);
    }
  });

  it('a code block a processor extracts names its virtual file and its real file apart', () => {
    const seen: LintedFile[] = [];
    const markdownBlocks: LinterNS.Processor = {
      preprocess: (text) => [{ text: text.replace(/^```sh\n|```\n$/gu, ''), filename: '0.sh' }],
      postprocess: (messages) => messages.flat(),
    };
    new Linter({ cwd: '/work/project' }).verify(
      '```sh\necho hi\n```\n',
      [
        { files: ['**/*.md'], processor: markdownBlocks },
        ...configFor(recording(seen), { 'sh/no-unused-declarations': 'error' }).map((entry) => ({
          ...entry,
          files: ['**/*.md/*.sh'],
        })),
      ],
      // `Linter` lints only `.js` blocks unless told otherwise; the `ESLint` class lints any
      // block a config entry matches.
      { filename: '/work/project/README.md', filterCodeBlock: () => true },
    );
    expect(seen).toEqual([
      {
        // ESLint names block `0.sh` of README.md by its index and name: `README.md/0_0.sh`.
        filename: '/work/project/README.md/0_0.sh',
        physicalFilename: '/work/project/README.md',
        cwd: '/work/project',
      },
    ]);
  });

  it('a convention keyed on the file gives each file its own declarations in one run', () => {
    const perFile: DeclarationConvention = {
      declaredCommands: (_sourceCode, file) => [
        {
          kind: 'file',
          name: file.filename.endsWith('a.sh') ? 'jq' : 'curl',
          path: `${file.filename}.commands`,
          line: 1,
        },
      ],
    };
    const linter = new Linter();
    const config = configFor(perFile);
    expect(linter.verify('jq .\n', config, { filename: 'a.sh' }).map(summarize)).toEqual([]);
    expect(linter.verify('jq .\n', config, { filename: 'b.sh' }).map(summarize)).toEqual([
      {
        ruleId: 'sh/no-unused-declarations',
        messageId: 'unusedFileDeclaration',
        message: outOfScriptMessage('curl', 'b.sh.commands:1'),
        line: 1,
        column: 1,
        endLine: undefined,
        endColumn: undefined,
        fix: undefined,
      },
    ]);
  });
});

describe('a declaration that is not one of the kinds stops linting with a named error', () => {
  const cases: [string, unknown, string][] = [
    [
      'a declaration without a kind (the old { name, range } shape)',
      { name: 'git', range: [0, 4] },
      `settings.sh.declarationConvention.declaredCommands[0]: returned an invalid declaration: \`kind\` is missing: it must be 'script', 'file' or 'described'; received {"name":"git","range":[0,4]}.`,
    ],
    [
      'an unknown kind',
      { kind: 'configuration', name: 'git', description: 'd' },
      `settings.sh.declarationConvention.declaredCommands[0]: returned an invalid declaration: \`kind\` must be 'script', 'file' or 'described', not "configuration"; received {"kind":"configuration","name":"git","description":"d"}.`,
    ],
    [
      'a script declaration without a range',
      { kind: 'script', name: 'git' },
      'settings.sh.declarationConvention.declaredCommands[0]: returned an invalid declaration: a script declaration needs `range`: two offsets [start, end) with 0 <= start <= end <= 8, the length of the linted text; received {"kind":"script","name":"git"}.',
    ],
    [
      // `echo hi\n` is 8 UTF-16 units long, so offset 9 is past its end.
      'a script range past the end of the text',
      { kind: 'script', name: 'git', range: [8, 9] },
      'settings.sh.declarationConvention.declaredCommands[0]: returned an invalid declaration: a script declaration needs `range`: two offsets [start, end) with 0 <= start <= end <= 8, the length of the linted text; received {"kind":"script","name":"git","range":[8,9]}.',
    ],
    [
      'a script range that ends before it starts',
      { kind: 'script', name: 'git', range: [3, 2] },
      'settings.sh.declarationConvention.declaredCommands[0]: returned an invalid declaration: a script declaration needs `range`: two offsets [start, end) with 0 <= start <= end <= 8, the length of the linted text; received {"kind":"script","name":"git","range":[3,2]}.',
    ],
    [
      'a file declaration without a path',
      { kind: 'file', name: 'git', line: 2 },
      'settings.sh.declarationConvention.declaredCommands[0]: returned an invalid declaration: a file declaration needs `path`: a non-empty single-line path, relative to `cwd` or absolute; received {"kind":"file","name":"git","line":2}.',
    ],
    [
      'a file path that spans lines',
      { kind: 'file', name: 'git', path: 'a\nb.commands' },
      'settings.sh.declarationConvention.declaredCommands[0]: returned an invalid declaration: a file declaration needs `path`: a non-empty single-line path, relative to `cwd` or absolute; received {"kind":"file","name":"git","path":"a\\nb.commands"}.',
    ],
    [
      'a file declaration with a line that is not a positive integer',
      { kind: 'file', name: 'git', path: 'p', line: 0 },
      'settings.sh.declarationConvention.declaredCommands[0]: returned an invalid declaration: the optional `line` of a file declaration must be a positive integer; received {"kind":"file","name":"git","path":"p","line":0}.',
    ],
    [
      'a described declaration without a description',
      { kind: 'described', name: 'git' },
      'settings.sh.declarationConvention.declaredCommands[0]: returned an invalid declaration: a described declaration needs `description`: a non-empty single line; received {"kind":"described","name":"git"}.',
    ],
    [
      'a described declaration whose description spans lines',
      { kind: 'described', name: 'git', description: 'the list\r\nin config' },
      'settings.sh.declarationConvention.declaredCommands[0]: returned an invalid declaration: a described declaration needs `description`: a non-empty single line; received {"kind":"described","name":"git","description":"the list\\r\\nin config"}.',
    ],
    [
      'a declaration without a name',
      { kind: 'file', path: 'p' },
      'settings.sh.declarationConvention.declaredCommands[0]: returned an invalid declaration: `name` must be a non-empty string; received {"kind":"file","path":"p"}.',
    ],
  ];

  for (const [label, declaration, message] of cases) {
    it(`${label}, in both consuming rules`, () => {
      const convention = { declaredCommands: () => [declaration] };
      for (const rule of ['sh/no-unused-declarations', 'sh/no-undeclared-commands']) {
        expect(() => lint('echo hi\n', convention, { [rule]: 'error' })).toThrow(message);
      }
    });
  }

  it('a range that ends exactly at the end of the text is valid', () => {
    const convention = fixed([{ kind: 'script', name: 'hi', range: [5, 7] }]);
    expect(lint('echo hi', convention, { 'sh/no-undeclared-commands': 'error' })).toEqual([]);
  });

  it('a declaredCommands that does not return an array', () => {
    const convention = { declaredCommands: () => 'git' };
    expect(() => lint('echo hi\n', convention)).toThrow(
      'settings.sh.declarationConvention.declaredCommands: must return an array; received "git".',
    );
  });
});

describe('readDeclaredCommands: one checked path for built-in and pack rules', () => {
  /** A pack rule that reports how many declarations of each kind the file has. */
  const countKinds = defineShellRule({
    meta: { schema: [], messages: { kinds: '{{kinds}}' } },
    create(context) {
      const convention = resolveDeclarationConvention(context);
      if (convention === null) return {};
      return {
        File(node) {
          const kinds = readDeclaredCommands(convention, context).map(({ kind }) => kind);
          context.report({ node, messageId: 'kinds', data: { kinds: kinds.join(' ') } });
        },
      };
    },
  });

  /** Lints `code` with only the pack rule, `convention` bound. */
  function lintWithPack(code: string, convention: unknown): string[] {
    return new Linter()
      .verify(
        code,
        [
          {
            files: ['**/*.sh'],
            plugins: { sh: shPlugin, pack: { rules: { 'count-kinds': countKinds } } },
            language: 'sh/sh',
            settings: { sh: { declarationConvention: convention } },
            rules: { 'pack/count-kinds': 'error' },
          },
        ],
        { filename: 'script.sh' },
      )
      .map(({ message }) => message);
  }

  it('returns the checked declarations of every kind', () => {
    const convention: DeclarationConvention = {
      declaredCommands: (sourceCode, file) => [
        ...commentPragma.declaredCommands(sourceCode, file),
        { kind: 'file', name: 'git', path: 'script.commands', line: 1 },
        { kind: 'described', name: 'make', description: 'the shared tool list' },
      ],
    };
    expect(lintWithPack('# uses: jq\njq .\n', convention)).toEqual(['script file described']);
  });

  it('throws exactly the error the built-in rules throw for a bad declaration', () => {
    const convention = { declaredCommands: () => [{ name: 'git', range: [0, 1] }] };
    const message = `settings.sh.declarationConvention.declaredCommands[0]: returned an invalid declaration: \`kind\` is missing: it must be 'script', 'file' or 'described'; received {"name":"git","range":[0,1]}.`;
    expect(() => lintWithPack('echo\n', convention)).toThrow(message);
    expect(() => lint('echo\n', convention)).toThrow(message);
  });

  it('hands the convention the frozen linted file, not the rule context', () => {
    const seen: LintedFile[] = [];
    lintWithPack('echo\n', {
      declaredCommands(_sourceCode: unknown, file: LintedFile) {
        seen.push(file);
        return [];
      },
    });
    expect(seen).toHaveLength(1);
    expect(Object.isFrozen(seen[0])).toBe(true);
    expect(Object.keys(seen[0]).sort()).toEqual(['cwd', 'filename', 'physicalFilename']);
  });
});

describe('silencing a report about a declaration outside the script', () => {
  /** `git` declared on line 1 of `script.commands`, and never run by the scripts below. */
  const sidecar = fixed([{ kind: 'file', name: 'git', path: 'script.commands', line: 1 }]);
  const report = {
    ruleId: 'sh/no-unused-declarations',
    messageId: 'unusedFileDeclaration',
    message: outOfScriptMessage('git', 'script.commands:1'),
    line: 1,
    column: 1,
    endLine: undefined,
    endColumn: undefined,
    fix: undefined,
  };
  /** ESLint's notice for a directive that suppressed nothing. */
  const unusedDirective =
    "Unused eslint-disable directive (no problems were reported from 'sh/no-unused-declarations').";

  it('no comment reaches it in a script that starts with a shebang', () => {
    expect(
      lint('#!/bin/sh # eslint-disable-line sh/no-unused-declarations\necho\n', sidecar),
    ).toEqual([report]);
    const nextLine = lint(
      '#!/bin/sh\n# eslint-disable-next-line sh/no-unused-declarations\necho\n',
      sidecar,
    );
    expect(nextLine.map(({ ruleId, line }) => [ruleId, line])).toEqual([
      ['sh/no-unused-declarations', 1],
      [null, 2],
    ]);
    const block = lint('#!/bin/sh\n# eslint-disable sh/no-unused-declarations\necho\n', sidecar);
    expect(block.map(({ ruleId, line }) => [ruleId, line])).toEqual([
      ['sh/no-unused-declarations', 1],
      [null, 2],
    ]);
    expect(nextLine[1].message).toBe(unusedDirective);
    expect(block[1].message).toBe(unusedDirective);
  });

  it('without a shebang, a directive on line 1 does', () => {
    expect(lint('# eslint-disable sh/no-unused-declarations\necho\n', sidecar)).toEqual([]);
    expect(lint('# eslint-disable-line sh/no-unused-declarations\necho\n', sidecar)).toEqual([]);
  });

  it('way out: fixing the declaration removes the report', () => {
    expect(lint('#!/bin/sh\necho\n', sidecar)).toEqual([report]);
    expect(lint('#!/bin/sh\necho\n', fixed([]))).toEqual([]);
  });

  it('way out: a files override turns the rule off for those scripts', () => {
    const config: LinterNS.Config[] = [
      ...configFor(sidecar),
      { files: ['legacy/*.sh'], rules: { 'sh/no-unused-declarations': 'off' } },
    ];
    const linter = new Linter();
    const code = '#!/bin/sh\necho\n';
    expect(linter.verify(code, config, { filename: 'legacy/old.sh' })).toEqual([]);
    expect(linter.verify(code, config, { filename: 'current/new.sh' }).map(summarize)).toEqual([
      report,
    ]);
  });

  it('way out: eslint --suppress-rule records the reports, and later runs hide them', () => {
    const root = mkdtempSync(join(tmpdir(), 'eslint-sh-suppress-'));
    try {
      writeFileSync(join(root, 'script.sh'), '#!/bin/sh\necho\n');
      // A real flat config, loading the built plugin, with the sidecar names held as data so a
      // later run can add one.
      writeFileSync(
        join(root, 'eslint.config.mjs'),
        `import sh from ${JSON.stringify(pathToFileURL(builtPlugin).href)};
import { readFileSync } from 'node:fs';
const names = JSON.parse(readFileSync(new URL('./names.json', import.meta.url), 'utf8'));
export default [
  {
    files: ['**/*.sh'],
    plugins: { sh },
    language: 'sh/sh',
    settings: {
      sh: {
        declarationConvention: {
          declaredCommands: () =>
            names.map((name, index) => ({ kind: 'file', name, path: 'script.commands', line: index + 1 })),
        },
      },
    },
    rules: { 'sh/no-unused-declarations': 'error' },
  },
];
`,
      );
      const eslint = (...args: string[]) =>
        spawnSync(process.execPath, [eslintBin, '--format', 'json', ...args, 'script.sh'], {
          cwd: root,
          encoding: 'utf8',
        });
      const messagesOf = (run: ReturnType<typeof eslint>) =>
        (JSON.parse(run.stdout) as [{ messages: { message: string }[] }])[0].messages.map(
          ({ message }) => message,
        );

      writeFileSync(join(root, 'names.json'), JSON.stringify(['git']));
      const record = eslint('--suppress-rule', 'sh/no-unused-declarations');
      expect(record.status).toBe(0);
      expect(JSON.parse(readFileSync(join(root, 'eslint-suppressions.json'), 'utf8'))).toEqual({
        'script.sh': { 'sh/no-unused-declarations': { count: 1 } },
      });

      // A later plain run applies the suppressions file: the recorded report is hidden.
      const later = eslint();
      expect(later.status).toBe(0);
      expect(messagesOf(later)).toEqual([]);

      // Once the file has more reports than were recorded, ESLint shows them all.
      writeFileSync(join(root, 'names.json'), JSON.stringify(['git', 'curl']));
      const more = eslint();
      expect(more.status).toBe(1);
      expect(messagesOf(more)).toEqual([
        outOfScriptMessage('git', 'script.commands:1'),
        outOfScriptMessage('curl', 'script.commands:2'),
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 60_000);
});
