/**
 * Ordinary files build a command-site index lazily; potentially deep files
 * validate it during parsing so depth refusals cannot escape from a rule.
 * The single `enumerateCommands` call per linted file is keyed by the raw
 * `CallExpr` identity analysis reports as `CommandSite.node` (issue #90,
 * criterion 3). `enumerateCommands` is wrapped in a counting spy here, in a
 * file of its own so the module mock does not reach any other suite.
 *
 * @see https://github.com/mike-north/eslint-sh/issues/90
 */
import type { Rule } from 'eslint';
import * as analyze from 'sh-ast/analyze';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ShellNode, ShellSourceCode } from '../src/index.js';
import { verifyShell } from './helpers.js';

vi.mock('sh-ast/analyze', async (importOriginal) => {
  const actual = await importOriginal<typeof import('sh-ast/analyze')>();
  return { ...actual, enumerateCommands: vi.fn(actual.enumerateCommands) };
});

const enumerateCommands = vi.mocked(analyze.enumerateCommands);

beforeEach(() => {
  enumerateCommands.mockClear();
});

/** Lints `code` with a rule that asks every command helper about every `CallExpr`. */
function lintAskingEveryCommand(code: string): (string | null)[] {
  const names: (string | null)[] = [];
  const probe: Rule.RuleModule = {
    meta: { type: 'problem', schema: [] },
    create(context) {
      const sourceCode = context.sourceCode as unknown as ShellSourceCode;
      return {
        CallExpr(node: Rule.Node) {
          const call = node as unknown as ShellNode;
          names.push(sourceCode.getCommandName(call));
          const res = sourceCode.resolveInvokedCommand(call);
          names.push(res?.effective.static ? res.effective.text : null);
        },
      };
    },
  };
  const messages = verifyShell(code, {
    plugins: { probe: { rules: { probe } } },
    rules: { 'probe/probe': 'error' },
  });
  expect(messages.filter((m) => m.fatal)).toEqual([]);
  return names;
}

it('enumerates commands once per file, however many helper calls the rules make', () => {
  const names = lintAskingEveryCommand('jq . ; sudo rm x ; echo $(nohup ls) ; FOO=1\n');
  // Four CallExprs, two helper calls each.
  expect(names).toEqual(['jq', 'jq', 'sudo', 'rm', 'echo', 'echo', 'nohup', 'ls', null, null]);
  expect(enumerateCommands).toHaveBeenCalledTimes(1);
});

it('builds a separate index for each linted file', () => {
  lintAskingEveryCommand('jq .\n');
  lintAskingEveryCommand('ls\n');
  expect(enumerateCommands).toHaveBeenCalledTimes(2);
});

it('indexes sites by the raw CallExpr object analysis reports as site.node', () => {
  lintAskingEveryCommand('jq . ; ls\n');
  const sites = enumerateCommands.mock.results[0]?.value as analyze.CommandSite[];
  // Each site must be keyed by the parser's own CallExpr object, which is a
  // Type-tagged syntax record, not a lowercase lint view node.
  expect(sites.map((site) => site.node.Type)).toEqual(['CallExpr', 'CallExpr']);
});

it('does not enumerate when no command helper is called', () => {
  verifyShell('jq .\n');
  expect(enumerateCommands).not.toHaveBeenCalled();
});

it('shares one enumeration between getCommandSites and the per-node helpers (issue #108)', () => {
  const sitesSeen: unknown[] = [];
  const probe: Rule.RuleModule = {
    meta: { type: 'problem', schema: [] },
    create(context) {
      const sourceCode = context.sourceCode as unknown as ShellSourceCode;
      return {
        CallExpr(node: Rule.Node) {
          sitesSeen.push(sourceCode.getCommandSites());
          sourceCode.getCommandName(node as unknown as ShellNode);
        },
        'File:exit'() {
          sitesSeen.push(sourceCode.getCommandSites());
        },
      };
    },
  };
  verifyShell('jq . ; echo $(ls)\n', {
    plugins: { probe: { rules: { probe } } },
    rules: { 'probe/probe': 'error' },
  });
  // Three CallExpr visits plus File:exit, all answered from one enumeration.
  expect(sitesSeen).toHaveLength(4);
  expect(new Set(sitesSeen).size).toBe(1);
  expect(enumerateCommands).toHaveBeenCalledTimes(1);
});

it('enumerates lazily on the first getCommandSites call (issue #108)', () => {
  const probe: Rule.RuleModule = {
    meta: { type: 'problem', schema: [] },
    create(context) {
      const sourceCode = context.sourceCode as unknown as ShellSourceCode;
      return {
        'File:exit'() {
          expect(enumerateCommands).not.toHaveBeenCalled();
          sourceCode.getCommandSites();
          sourceCode.getCommandSites();
        },
      };
    },
  };
  verifyShell('jq .\n', {
    plugins: { probe: { rules: { probe } } },
    rules: { 'probe/probe': 'error' },
  });
  expect(enumerateCommands).toHaveBeenCalledTimes(1);
});
