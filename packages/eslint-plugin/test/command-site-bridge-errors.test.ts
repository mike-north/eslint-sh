/**
 * The command-site bridge's documented rejections, and that each surfaces as
 * its own error with its own message rather than as an incidental JavaScript
 * error from reading a property of a missing value:
 *
 * - `buildCommandSiteIndex` throws `TypeError` when the file has no associated
 *   parsed syntax (a view built by hand, not by this language's parser).
 * - `viewCommandSites` throws `Error` when a site's `CallExpr` has no view node
 *   in the file it is asked to view the sites in (an index built for a
 *   different file).
 * - `rawCallExprFor` throws `TypeError` when the node is not a parsed
 *   `CallExpr` (a copy of a view node has no syntax).
 *
 * @see ../src/language/command-resolution.ts — TSDoc `@throws` of each function
 */
import { LangZsh, parseWithPositionsSync } from 'sh-ast';
import { describe, expect, it } from 'vitest';
import {
  buildCommandSiteIndex,
  rawCallExprFor,
  viewCommandSites,
  viewCommandInventory,
} from '../src/language/command-resolution.js';
import { adaptSyntaxFile, syntaxForNode } from '../src/language/syntax-view.js';
import type { ShellFile, ShellNode } from '../src/language/syntax-view.js';

/** Projects `source` exactly as the language's parser does. */
function viewOf(source: string): ShellFile {
  const parsed = parseWithPositionsSync(source, { KeepComments: true });
  return adaptSyntaxFile(parsed.File, source, parsed.Positions);
}

/**
 * Asserts that `run` throws an instance of exactly `type` (not a subclass
 * standing in for it) whose message is `message`.
 */
function expectThrown(
  run: () => unknown,
  type: ErrorConstructor,
  message: string,
  code: string,
): void {
  let thrown: unknown;
  try {
    run();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(type);
  expect((thrown as Error).constructor).toBe(type);
  expect((thrown as Error).message).toBe(message);
  expect(thrown).toHaveProperty('code', code);
}

describe('buildCommandSiteIndex', () => {
  it('rejects a hand-built File that has no parsed syntax', () => {
    const file: ShellFile = {
      type: 'File',
      range: [0, 0],
      loc: { start: { line: 1, column: 1 }, end: { line: 1, column: 1 } },
      last: [],
      name: '',
      stmts: [],
    };
    expectThrown(
      () => buildCommandSiteIndex(file, 'bash'),
      TypeError,
      'expected a parsed shell File from this language adapter',
      'ESLINT_SH_FILE_NODE',
    );
  });
});

describe('viewCommandSites', () => {
  it('rejects an index built for a different file', () => {
    const index = buildCommandSiteIndex(viewOf('echo hi\n'), 'bash');
    expectThrown(
      () => viewCommandSites(viewOf('echo hi\n'), index),
      Error,
      'command site has no CallExpr in the lint view of this file',
      'ESLINT_SH_COMMAND_SITE_VIEW',
    );
  });
});

describe('rawCallExprFor', () => {
  it('rejects a copy of a CallExpr view node', () => {
    const stmt = viewOf('echo hi\n').stmts[0] as unknown as { cmd: ShellNode };
    expectThrown(
      () => rawCallExprFor({ ...stmt.cmd }),
      TypeError,
      'expected a parsed shell CallExpr from this language adapter',
      'ESLINT_SH_CALL_NODE',
    );
  });
});

it('refuses a foreign opaque construct instead of dropping its uncertainty', () => {
  const code = 'echo "${a[(r)raw]}"\n';
  const parsed = parseWithPositionsSync(code, { Variant: LangZsh });
  const file = adaptSyntaxFile(parsed.File, code, parsed.Positions);
  const index = buildCommandSiteIndex(file, 'bash');
  // Isolate the uncertainty association failure from the independently tested site association.
  expectThrown(
    () => viewCommandInventory(viewOf('echo hi\n'), { ...index, sites: [] }),
    Error,
    'command uncertainty has no node in the lint view of this file',
    'ESLINT_SH_COMMAND_UNCERTAINTY_VIEW',
  );
});

it('maps an uncertainty whose node is not a FlagsArithm to its lint view (a future analysis reason must not fail linting)', () => {
  const file = viewOf('echo hi\n');
  const stmt = file.stmts[0] as unknown as { cmd: ShellNode };
  const syntax = syntaxForNode(stmt.cmd);
  if (syntax?.Type !== 'CallExpr') throw new Error('fixture: expected a CallExpr');
  const base = buildCommandSiteIndex(file, 'bash');
  const index = {
    ...base,
    uncertainties: [
      // Stands in for a reason sh-analysis may add later, reported on another node type.
      { reason: 'opaque-zsh-subscript', node: syntax, context: [] },
    ],
  } as unknown as Parameters<typeof viewCommandInventory>[1];
  const inventory = viewCommandInventory(file, index);
  expect(inventory.uncertainties).toHaveLength(1);
  expect(inventory.uncertainties[0]?.node).toBe(stmt.cmd);
  expect(inventory.uncertainties[0]?.node.type).toBe('CallExpr');
});
