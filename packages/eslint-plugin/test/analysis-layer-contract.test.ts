/** Cross-package outcomes: direct dependencies and one faithful, source-mapped inventory. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { ShellNode, ShellSourceCode } from '../src/index.js';
import { verifyShell } from './helpers.js';

it.each(['eslint-plugin', 'eslint-sh'])('removes forwarding syntax subpaths from %s', (name) => {
  const manifest = JSON.parse(
    readFileSync(new URL(`../../${name}/package.json`, import.meta.url), 'utf8'),
  ) as { exports: Record<string, unknown> };
  expect(Object.keys(manifest.exports)).toEqual(['.']);
});

it('maps opaque Zsh inventory to the original ESLint node with context and UTF-16 coordinates', () => {
  const code = 'f() {\r\n  echo "😀日本" "${a[(r)$(hidden)]}"\r\n  date\r\n}\r\n';
  let source: ShellSourceCode | undefined;
  let opaque: ShellNode | undefined;
  const messages = verifyShell(code, {
    languageOptions: { dialect: 'zsh' },
    plugins: {
      probe: {
        rules: {
          inventory: {
            meta: { schema: [] },
            create(context) {
              source = context.sourceCode as unknown as ShellSourceCode;
              return {
                FlagsArithm(node) {
                  opaque = node as ShellNode;
                },
              };
            },
          },
        },
      },
    },
    rules: { 'probe/inventory': 'error' },
  });
  expect(messages).toEqual([]);
  if (!source || !opaque) throw new Error('expected parsed source and opaque view');
  const inventory = source.getCommandInventory();
  expect(inventory.commands.map((site) => site.argv0)).toEqual([
    { static: true, text: 'echo' },
    { static: true, text: 'date' },
  ]);
  expect(inventory.uncertainties).toHaveLength(1);
  const uncertainty = inventory.uncertainties[0];
  expect(uncertainty.reason).toBe('opaque-zsh-subscript');
  expect(uncertainty.context).toEqual([{ kind: 'function', names: ['f'] }]);
  const frame = uncertainty.context[0];
  if (frame.kind !== 'function') throw new Error('expected a function frame');
  expect(Object.isFrozen(frame.names)).toBe(true);
  expect(uncertainty.node).toBe(opaque);
  expect(source.getSyntax(uncertainty.node)).toBe(source.getSyntax(opaque));
  // Line 2 prefix is 19 UTF-16 units; the CRLF first line occupies 7 units.
  expect(uncertainty.node.range).toEqual([26, 38]);
  expect(uncertainty.node.loc).toEqual({
    start: { line: 2, column: 20 },
    end: { line: 2, column: 32 },
  });
  expect(code.slice(...uncertainty.node.range)).toContain('$(hidden)');
  expect(Object.isFrozen(inventory)).toBe(true);
  expect(Object.isFrozen(inventory.uncertainties)).toBe(true);
  expect(Object.isFrozen(uncertainty.context)).toBe(true);
  expect(source.getCommandInventory()).toBe(inventory);
});

it('does not invent uncertainty for quoted text or ordinary represented command substitution', () => {
  const messages = verifyShell('echo \'${a[(r)$(hidden)]}\' "$(date)"\n', {
    languageOptions: { dialect: 'zsh' },
    plugins: {
      probe: {
        rules: {
          inventory: {
            meta: { schema: [] },
            create(context) {
              const source = context.sourceCode as unknown as ShellSourceCode;
              return {
                File() {
                  const inventory = source.getCommandInventory();
                  expect(inventory.commands).toHaveLength(2);
                  expect(inventory.uncertainties).toEqual([]);
                },
              };
            },
          },
        },
      },
    },
    rules: { 'probe/inventory': 'error' },
  });
  expect(messages).toEqual([]);
});

it('preserves declarations when opaque executable syntax makes unusedness unknowable', async () => {
  const { commentPragma } = await import('../src/index.js');
  expect(
    verifyShell('# uses: hidden\necho "${a[(r)plain]}"\n', {
      languageOptions: { dialect: 'zsh' },
      settings: { sh: { declarationConvention: commentPragma } },
      rules: { 'sh/no-unused-declarations': 'error' },
    }),
  ).toEqual([]);
});

it('keeps known command diagnostics while reporting opaque executable syntax separately', () => {
  const messages = verifyShell('echo "😀" "${a[(r)$(hidden)]}"\ncurl x\n', {
    languageOptions: { dialect: 'zsh' },
    rules: { 'sh/no-dynamic-invocation': 'error' },
  });
  expect(messages).toHaveLength(1);
  expect(messages[0]).toMatchObject({
    messageId: 'opaqueExecutable',
    line: 1,
  });
  expect(messages[0].fatal).not.toBe(true);
});

it('opaque code remains reviewable even in allowed dispatchers while computed argv keeps its exemption', () => {
  const code = 'dispatch() { "$tool"; echo "${a[(r)plain]}"; bash -c "echo hidden"; }\n';
  const messages = verifyShell(code, {
    languageOptions: { dialect: 'zsh' },
    rules: { 'sh/no-dynamic-invocation': ['error', { allowInFunctions: ['dispatch'] }] },
  });
  expect(messages.map(({ messageId }) => messageId)).toEqual([
    'opaqueExecutable',
    'embeddedCommand',
  ]);
});

it('known dependency reports remain useful while the harvest carries opaque limits', async () => {
  const { commentPragma } = await import('../src/index.js');
  const { harvestCommands } = await import('../src/command-harvest/harvest-commands.js');
  const { sourceCodeFor } = await import('./declaration-convention-harness.js');
  const code = 'echo "${a[(r)plain]}"\ncurl x\n';
  const harvest = harvestCommands(sourceCodeFor(code, { dialect: 'zsh' }));
  expect([...harvest.commands.keys()]).toEqual(['curl']);
  expect(harvest.uncertainties).toHaveLength(1);
  expect(harvest.uncertainties[0].reason).toBe('opaque-zsh-subscript');
  const messages = verifyShell(code, {
    languageOptions: { dialect: 'zsh' },
    settings: { sh: { declarationConvention: commentPragma } },
    rules: { 'sh/no-undeclared-commands': 'error' },
  });
  expect(messages.map(({ messageId }) => messageId)).toEqual(['undeclaredCommand']);
  expect(messages[0].message).toContain('curl');
});

it('declines opaque-file fixes but still removes proven unused declarations from complete input', async () => {
  const { Linter } = await import('eslint');
  const { default: plugin, commentPragma } = await import('../src/index.js');
  const configuration = {
    files: ['**/*.sh'],
    plugins: { sh: plugin },
    language: 'sh/sh',
    languageOptions: { dialect: 'zsh' },
    settings: { sh: { declarationConvention: commentPragma } },
    rules: { 'sh/no-unused-declarations': 'error' },
  };
  const opaque = '# uses: hidden\necho "${a[(r)plain]}"\n';
  expect(new Linter().verifyAndFix(opaque, configuration, { filename: 'test.sh' })).toEqual({
    fixed: false,
    output: opaque,
    messages: [],
  });
  expect(
    new Linter().verifyAndFix('# uses: hidden\necho ready\n', configuration, {
      filename: 'test.sh',
    }),
  ).toEqual({ fixed: true, output: 'echo ready\n', messages: [] });
});

it('view helpers retain the analysis UTF-8 text-domain uncertainty', async () => {
  const { sourceCodeFor } = await import('./declaration-convention-harness.js');
  const source = sourceCodeFor(String.raw`printf $'\xE9' $'\uD800' $'\0' $'\u00e9'`);
  const call = source.getCommandInventory().commands[0];
  expect(call.argv.slice(1)).toEqual([
    { static: false, reason: 'unsupported' },
    { static: false, reason: 'unsupported' },
    { static: false, reason: 'unsupported' },
    { static: false, reason: 'locale' },
  ]);
  expect(call.node.args.slice(1).map((word) => source.resolveWord(word))).toEqual(
    call.argv.slice(1),
  );
});
