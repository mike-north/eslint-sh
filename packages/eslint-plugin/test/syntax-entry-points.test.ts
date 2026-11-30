/** Package ownership is observable through Node resolution, runtime operations and error identity. */
import { createRequire } from 'node:module';
import { expect, it } from 'vitest';
import { LangBash, parseSync, printSync, ShAstError } from 'sh-ast';
import { enumerateCommands, ShAnalysisError, ShAnalyzeMaxDepthError } from 'sh-analysis';
import * as root from '../src/index.js';

it.each(['@eslint-sh/eslint-plugin/syntax', '@eslint-sh/eslint-plugin/syntax/analyze'])(
  'rejects removed forwarding export %s',
  (specifier) => {
    const require = createRequire(import.meta.url);
    expect(() => require.resolve(specifier)).toThrow(/not defined by "exports"/);
  },
);

it('consumes syntax operations/constants and independent analysis through their authoritative packages', () => {
  const file = parseSync('echo hi\n', { Variant: LangBash });
  expect(printSync(file)).toBe('echo hi\n');
  const inventory = enumerateCommands(file, { dialect: 'bash' });
  expect(inventory.commands[0]?.node).toBe(file.Stmts?.[0]?.Cmd);
  expect(inventory.commands[0]?.argv0).toEqual({ static: true, text: 'echo' });
  expect(inventory.uncertainties).toEqual([]);
  const error = new ShAnalyzeMaxDepthError(500);
  expect(error).toBeInstanceOf(ShAnalysisError);
  expect(error).not.toBeInstanceOf(ShAstError);
  expect(error.code).toBe('SH_ANALYSIS_MAX_DEPTH');
});

it('keeps the plugin root focused on ESLint adapters and policy', () => {
  for (const name of [
    'parseSync',
    'printSync',
    'enumerateCommands',
    'resolveWord',
    'ShAnalysisError',
  ]) {
    expect(root).not.toHaveProperty(name);
  }
});
