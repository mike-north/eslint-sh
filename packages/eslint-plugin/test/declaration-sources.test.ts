/**
 * Where a declaration lives, and which file is being linted
 * (https://github.com/mike-north/eslint-sh/issues/204).
 *
 * A `DeclaredCommand` is one of three named kinds: written in the script
 * (`kind` `'script'` or absent, with a `range`), in another file (`'file'`,
 * with a `path` and optional `line`), or by configuration
 * (`'configuration'`, with a `description`). `sh/no-unused-declarations`
 * reports each kind accordingly, and `declaredCommands` receives the
 * `LintedFile` it is asked about.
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
import { Linter } from 'eslint';
import type { Linter as LinterNS } from 'eslint';
import { describe, expect, it } from 'vitest';
import shPlugin, { commentPragma } from '../src/index.js';
import type { DeclarationConvention, DeclaredCommand, LintedFile } from '../src/index.js';

/** The message the rule gives an in-script declaration, unchanged by issue #204. */
function inScriptMessage(command: string): string {
  return `'${command}' is declared but never used. Remove the declaration so the script's stated dependencies match what it runs.`;
}

/** The message the rule gives a declaration in another file or in configuration. */
function outOfScriptMessage(command: string, source: string): string {
  return `'${command}' is declared in ${source} but this script never uses it. Remove the declaration from ${source} so the script's stated dependencies match what it runs.`;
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

/**
 * `commentPragma` with every declaration's kind written out (`kind:
 * 'script'`), so the explicit and the absent forms can be compared.
 */
const explicitScriptPragma: DeclarationConvention = {
  declaredCommands: (sourceCode, file) =>
    commentPragma
      .declaredCommands(sourceCode, file)
      .map((declared) => ({ ...declared, kind: 'script' as const })),
  removeDeclaration: (sourceCode, declared, fixer) =>
    commentPragma.removeDeclaration(sourceCode, declared, fixer),
};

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

  it('an absent kind (the original { name, range } shape) reports as before, on a CRLF multibyte script', () => {
    expect(lint(crlfMultibyte, commentPragma)).toEqual(expected);
  });

  it("an explicit kind: 'script' reports identically", () => {
    expect(lint(crlfMultibyte, explicitScriptPragma)).toEqual(expected);
  });

  it('eslint --fix removes the stale names and keeps the CRLF line endings', () => {
    for (const convention of [commentPragma, explicitScriptPragma]) {
      const result = new Linter().verifyAndFix(crlfMultibyte, configFor(convention), {
        filename: 'script.sh',
      });
      expect(result.output).toBe('#!/bin/sh\r\n# uses: jq\r\njq .\r\n');
      expect(result.messages).toEqual([]);
    }
  });

  it('a used script declaration, in either form, reports nothing', () => {
    const code = '# uses: 日本\n日本 "😀"\n';
    expect(lint(code, commentPragma)).toEqual([]);
    expect(lint(code, explicitScriptPragma)).toEqual([]);
  });
});

describe('file declarations name their file and line, sit at the file start, and have no fix', () => {
  const sidecar = fixed([
    { kind: 'file', name: 'jq', path: 'tools/deploy.commands', line: 1 },
    { kind: 'file', name: 'git', path: 'tools/deploy.commands', line: 2 },
    { kind: 'file', name: 'curl', path: 'tools/shared.commands' },
    { kind: 'file', name: 'sed', path: 'ツール/日本.commands', line: 7 },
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
    ]);
  });

  it('a used one reports nothing, on a CRLF multibyte script too', () => {
    expect(lint('jq . "日本語 😀"\r\ngit log\r\ncurl x\r\nsed -n 1p\r\n', sidecar)).toEqual([]);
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
    ]);
  });
});

describe('configuration declarations name their configuration, sit at the file start, and have no fix', () => {
  const configured = fixed([
    {
      kind: 'configuration',
      name: 'git',
      description: 'the `web` image list in eslint.config.js',
    },
    { kind: 'configuration', name: 'jq', description: 'the `web` image list in eslint.config.js' },
  ]);

  it('reports an unused one with its description', () => {
    expect(lint('jq .\n', configured)).toEqual([
      {
        ruleId: 'sh/no-unused-declarations',
        messageId: 'unusedConfigurationDeclaration',
        message: outOfScriptMessage('git', 'the `web` image list in eslint.config.js'),
        line: 1,
        column: 1,
        endLine: undefined,
        endColumn: undefined,
        fix: undefined,
      },
    ]);
  });

  it('a used one reports nothing', () => {
    expect(lint('git log | jq .\n', configured)).toEqual([]);
  });
});

describe('one convention may mix kinds', () => {
  /** In-script `# uses:` names, plus one sidecar and one configured name, with a recording hook. */
  function mixed(hookCalls: DeclaredCommand[]): DeclarationConvention {
    return {
      declaredCommands: (sourceCode, file) => [
        ...commentPragma.declaredCommands(sourceCode, file),
        { kind: 'file', name: 'git', path: 'script.commands', line: 4 },
        { kind: 'configuration', name: 'make', description: 'the shared tool list' },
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
        messageId: 'unusedConfigurationDeclaration',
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
    expect(hookCalls).toEqual([{ name: 'tar', range: [8, 11] }]);
  });

  it('sh/no-undeclared-commands counts every kind as declared', () => {
    const rules = { 'sh/no-undeclared-commands': 'error' } as const;
    // tar (script), git (file) and make (configuration) are declared; curl is not.
    expect(lint('# uses: tar\ntar -x\ngit log\nmake\ncurl x\n', mixed([]), rules)).toEqual([
      {
        ruleId: 'sh/no-undeclared-commands',
        messageId: 'undeclaredCommand',
        message:
          "'curl' is used but not declared. Declare it with the project's declaration convention so the script's dependencies are stated up front.",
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
      'an unknown kind',
      { kind: 'manifest', name: 'git', path: 'p' },
      `Invalid settings.sh.declarationConvention: \`declaredCommands\` returned the declaration {"kind":"manifest","name":"git","path":"p"}, but \`kind\` must be 'script' (or absent), 'file' or 'configuration', not "manifest".`,
    ],
    [
      'a file declaration without a path',
      { kind: 'file', name: 'git', line: 2 },
      'Invalid settings.sh.declarationConvention: `declaredCommands` returned the declaration {"kind":"file","name":"git","line":2}, but a file declaration needs `path`: a non-empty string.',
    ],
    [
      'a file declaration with a line that is not a positive integer',
      { kind: 'file', name: 'git', path: 'p', line: 0 },
      'Invalid settings.sh.declarationConvention: `declaredCommands` returned the declaration {"kind":"file","name":"git","path":"p","line":0}, but the optional `line` of a file declaration must be a positive integer.',
    ],
    [
      'a configuration declaration without a description',
      { kind: 'configuration', name: 'git' },
      'Invalid settings.sh.declarationConvention: `declaredCommands` returned the declaration {"kind":"configuration","name":"git"}, but a configuration declaration needs `description`: a non-empty string.',
    ],
    [
      'a script declaration without a range',
      { name: 'git' },
      'Invalid settings.sh.declarationConvention: `declaredCommands` returned the declaration {"name":"git"}, but a script declaration needs `range`: two offsets [start, end) with 0 <= start <= end.',
    ],
    [
      'a declaration without a name',
      { kind: 'file', path: 'p' },
      'Invalid settings.sh.declarationConvention: `declaredCommands` returned the declaration {"kind":"file","path":"p"}, but `name` must be a non-empty string.',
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

  it('a declaredCommands that does not return an array', () => {
    const convention = { declaredCommands: () => 'git' };
    expect(() => lint('echo hi\n', convention)).toThrow(
      'Invalid settings.sh.declarationConvention: `declaredCommands` must return an array, but returned "git".',
    );
  });
});
