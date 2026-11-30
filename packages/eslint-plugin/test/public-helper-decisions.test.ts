/** Public helper contracts: shared declaration policy and position-aware lint words. */
import { Linter } from 'eslint';
import type { Linter as LinterNS } from 'eslint';
import { describe, expect, it } from 'vitest';
import sh, * as root from '../src/index.js';
import * as publishedRoot from '@eslint-sh/eslint-plugin';
import * as umbrellaRoot from '../../eslint-sh/dist/index.js';
import { defineShellRule, commentPragma } from '../src/index.js';
import type { DeclaredCommand, ShellRuleContext, ShellNode } from '../src/index.js';
import { parseSync } from 'sh-ast';
import { resolveWord as analyzeWord } from 'sh-analysis';
import { childNodes } from '../src/language/syntax-view.js';
import { typeFixtureDiagnostics } from './type-fixture.js';

/** Runs a custom consumer with the same registered language and settings as built-ins. */
function inspect<T>(text: string, read: (context: ShellRuleContext) => T, settings = {}): T {
  let result: { readonly value: T } | undefined;
  const probe = defineShellRule({
    meta: { schema: [], messages: {} },
    create(context) {
      return {
        File() {
          result = { value: read(context) };
        },
      };
    },
  });
  const messages = new Linter().verify(
    text,
    {
      files: ['**/*.sh'],
      plugins: { sh, probe: { rules: { probe } } },
      language: 'sh/sh',
      settings,
      rules: { 'probe/probe': 'error' },
    },
    { filename: 'script.sh' },
  );
  expect(messages).toEqual([]);
  if (result === undefined) throw new Error('the custom consumer did not run');
  return result.value;
}

/** Bound policy records are validated before a rule can use their locations or provenance. */
describe('getDeclaredCommands shared settings contract (#243)', () => {
  it('distinguishes no binding from a bound empty declaration list', () => {
    expect(inspect('echo hi\n', root.getDeclaredCommands)).toBeNull();
    expect(
      inspect('echo hi\n', root.getDeclaredCommands, {
        sh: { declarationConvention: { declaredCommands: () => [] } },
      }),
    ).toEqual([]);
  });

  it('preserves concrete declarations and frozen file metadata', () => {
    const declarations: DeclaredCommand[] = [
      { kind: 'script', name: '日本', range: [8, 10] },
      { kind: 'file', name: 'jq', path: 'tools.commands', line: 2 },
      { kind: 'described', name: 'curl', description: 'image tools' },
    ];
    expect(
      inspect('# uses: 日本\necho hi\n', root.getDeclaredCommands, {
        sh: {
          declarationConvention: {
            declaredCommands(_source: unknown, file: object) {
              expect(file).toEqual({
                filename: 'script.sh',
                physicalFilename: 'script.sh',
                cwd: process.cwd(),
              });
              expect(Object.isFrozen(file)).toBe(true);
              return declarations;
            },
          },
        },
      }),
    ).toBe(declarations);
  });

  it.each([
    ['invalid binding', 'jq', 'expected a declaration convention'],
    ['invalid output', { declaredCommands: () => 'jq' }, 'must return an array'],
    [
      'invalid range',
      { declaredCommands: () => [{ kind: 'script', name: 'jq', range: [0, 999] }] },
      'two offsets',
    ],
    [
      'invalid provenance',
      { declaredCommands: () => [{ kind: 'file', name: 'jq', path: '' }] },
      'single-line path',
    ],
  ])('rejects %s with the shared setting named', (_name, binding, detail) => {
    expect(() =>
      inspect('echo hi\n', root.getDeclaredCommands, { sh: { declarationConvention: binding } }),
    ).toThrow('settings.sh.declarationConvention');
    expect(() =>
      inspect('echo hi\n', root.getDeclaredCommands, { sh: { declarationConvention: binding } }),
    ).toThrow(detail);
  });

  it('built-in autofix calls the bound removal hook with exact UTF-16 edits and multibyte bytes', () => {
    const calls: string[] = [];
    const convention = {
      ...commentPragma,
      removeDeclaration(...args: Parameters<typeof commentPragma.removeDeclaration>) {
        calls.push(args[1].name);
        return commentPragma.removeDeclaration(...args);
      },
    };
    const config: LinterNS.Config = {
      files: ['**/*.sh'],
      plugins: { sh },
      language: 'sh/sh',
      settings: { sh: { declarationConvention: convention } },
      rules: { 'sh/no-unused-declarations': 'error', 'sh/no-undeclared-commands': 'error' },
    };
    const text = '#!/bin/sh\r\n# uses: 日本 😀 jq\r\njq "é"\r\n';
    const messages = new Linter().verify(text, config, { filename: 'script.sh' });
    expect(messages.map(({ fix }) => fix)).toEqual([
      { range: [19, 22], text: '' },
      { range: [22, 25], text: '' },
    ]);
    const fixed = new Linter().verifyAndFix(text, config, { filename: 'script.sh' });
    expect(Buffer.from(fixed.output)).toEqual(Buffer.from('#!/bin/sh\r\n# uses: jq\r\njq "é"\r\n'));
    expect(fixed.messages).toEqual([]);
    expect(calls).toContain('日本');
    expect(calls).toContain('😀');
  });

  it('real built-in rules reject the old option binding', () => {
    expect(() =>
      new Linter().verify(
        'jq .\n',
        {
          files: ['**/*.sh'],
          plugins: { sh },
          language: 'sh/sh',
          rules: { 'sh/no-undeclared-commands': ['error', { declarationConvention: 'jq' }] },
        },
        { filename: 'script.sh' },
      ),
    ).toThrow();
  });
});

/** Expectations follow shell grammar, independently of either convenience method. */
describe('ShellSourceCode.resolveWord grammar policy (#256)', () => {
  it.each([
    ['echo PATH=a:~/bin\n', { static: false, reason: 'tilde' }, null],
    ['PATH=a:~/bin\n', { static: false, reason: 'tilde' }, null],
    ['echo ~/bin\n', { static: false, reason: 'tilde' }, null],
    ['echo 日本😀\r\n', { static: true, text: '日本😀' }, '日本😀'],
    ['echo "日本😀"\n', { static: true, text: '日本😀' }, '日本😀'],
    ["echo 'a'$'\\t'\n", { static: true, text: 'a\t' }, 'a\t'],
    ['echo "x$HOME"\n', { static: false, reason: 'expansion' }, null],
    ['echo $(pwd)\n', { static: false, reason: 'expansion' }, null],
    ['echo "a:~/bin"\n', { static: true, text: 'a:~/bin' }, 'a:~/bin'],
    ['echo *.sh\n', { static: false, reason: 'glob' }, null],
    ['echo > a:~/bin\n', { static: false, reason: 'tilde' }, null],
  ] as const)('resolves %s with a hand-written result', (text, expected, expectedText) => {
    const observations = inspect(text, ({ sourceCode }) => {
      // Select the complete word spelling from the tree, including nested expansion cases.
      const pending: ShellNode[] = [sourceCode.ast];
      while (pending.length) {
        const node = pending.shift();
        if (!node) continue;
        if (node.type === 'Word' && sourceCode.getText(node) !== 'echo') {
          return [sourceCode.resolveWord(node), sourceCode.resolveWordText(node)];
        }
        pending.push(...childNodes(node));
      }
      throw new Error('fixture has no value word');
    });
    expect(observations).toEqual([expected, expectedText]);
  });

  it('explicit options override the grammar default without merging missing fields', () => {
    const observed = inspect('echo a:~/bin\n', ({ sourceCode }) => {
      const call = sourceCode.ast.stmts[0]?.cmd;
      if (call?.type !== 'CallExpr') throw new Error('expected CallExpr');
      const word = call.args[1];
      return [
        sourceCode.resolveWord(word),
        sourceCode.resolveWordText(word),
        sourceCode.resolveWord(word, { context: 'assignment-value' }),
        sourceCode.resolveWordText(word, { context: 'assignment-value' }),
        sourceCode.resolveWord(word, {}),
      ];
    });
    expect(observed).toEqual([
      { static: true, text: 'a:~/bin' },
      'a:~/bin',
      { static: false, reason: 'tilde' },
      null,
      { static: false, reason: 'tilde' },
    ]);
  });

  it('can explicitly resolve an assignment value as a command argument', () => {
    expect(
      inspect('PATH=a:~/bin\n', ({ sourceCode }) => {
        const call = sourceCode.ast.stmts[0]?.cmd;
        if (call?.type !== 'CallExpr') throw new Error('expected assignment CallExpr');
        const word = call.assigns[0]?.value;
        if (!word) throw new Error('expected assignment value');
        return [
          sourceCode.resolveWord(word, { context: 'command-argument' }),
          sourceCode.resolveWordText(word, { context: 'command-argument' }),
        ];
      }),
    ).toEqual([{ static: true, text: 'a:~/bin' }, 'a:~/bin']);
  });

  it('requires explicit assignment context for an escaped value in the public helper', () => {
    expect(
      inspect('label=a\\ b\n', ({ sourceCode }) => {
        const call = sourceCode.ast.stmts[0]?.cmd;
        if (call?.type !== 'CallExpr') throw new Error('expected assignment CallExpr');
        const word = call.assigns[0]?.value;
        if (!word) throw new Error('expected assignment value');
        return [
          sourceCode.resolveWord(word),
          sourceCode.resolveWord(word, { context: 'assignment-value' }),
        ];
      }),
    ).toEqual([
      { static: false, reason: 'unsupported' },
      { static: true, text: 'a b' },
    ]);
  });

  it('keeps the syntax analyzer on raw syntax records with its conservative default', () => {
    const file = parseSync('echo PATH=a:~/bin\n');
    const cmd = file.Stmts?.[0]?.Cmd;
    if (cmd?.Type !== 'CallExpr' || !cmd.Args[1]) throw new Error('expected raw argument');
    expect(analyzeWord(cmd.Args[1])).toEqual({ static: false, reason: 'tilde' });
  });
});

describe('public roots expose rule types and registered runtime handles (#256/#259)', () => {
  it.each(['resolveWord', 'ShellLanguage', 'ShellSourceCode', 'readDeclaredCommands'])(
    'has no runtime root export %s',
    (name) => {
      for (const surface of [root, publishedRoot, umbrellaRoot]) {
        expect(Object.keys(surface)).not.toContain(name);
      }
      expect(sh.languages.sh).toBeDefined();
    },
  );

  it(
    'type-checks type-only annotations and rejects construction, instanceof and obsolete imports',
    { timeout: 60_000 },
    () => {
      expect(typeFixtureDiagnostics('public-helper-decisions.fixture.ts')).toEqual([]);
    },
  );
});
