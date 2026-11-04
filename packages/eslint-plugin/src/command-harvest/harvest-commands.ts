/**
 * The command harvest in lint-view terms: which external commands a linted
 * shell file depends on, each with its first use as nodes a rule can report.
 *
 * "Usage" here is the definition the declaration-convention rules compare
 * declarations against: every command name the file statically runs, minus
 * the shell's builtins and minus functions the file defines itself, following
 * transparent wrappers so that `sudo curl …` uses both `sudo` and `curl`.
 *
 * The harvest itself is `@eslint-sh/ast-services`' harvest, the one
 * implementation CI inventories also use. This module runs it over the very
 * parse ESLint is linting, on the file's shared command-site index (so the
 * file is enumerated once, not once per rule), and only re-expresses its
 * answer: it drops
 * dynamic usages (they name no knowable command; `no-dynamic-invocation`
 * reports them), keeps each name's first use, and maps the parser records it
 * returns to the lint view's nodes and command sites.
 */
import { harvestEnumeratedCommands } from '@eslint-sh/ast-services/internal';
import type { CommandSite } from 'sh-ast/analyze';
import type { WrapperSpec } from 'sh-ast/analyze';
import { commandSiteIndexFor } from '../language/command-resolution.js';
import type { ShellCommandSite } from '../language/command-resolution.js';
import { variantForDialect } from '../language/shell-language.js';
import type { ShellSourceCode } from '../language/shell-source-code.js';
import { syntaxForNode, viewForSyntax } from '../language/syntax-view.js';
import type { ShellNode } from '../language/syntax-view.js';

/**
 * Options for {@link harvestCommands}.
 *
 * @internal
 */
export interface HarvestCommandsOptions {
  /**
   * The transparent-wrapper table to follow, forwarded to the shared harvest
   * unchanged. It **replaces** the default table (spread the defaults in to
   * extend them). Defaults to the shared harvest's `defaultHarvestWrappers`
   * for the file's dialect: `sh-ast/analyze`'s `DEFAULT_TRANSPARENT_WRAPPERS`,
   * plus bats' `run` under `bats`.
   */
  readonly transparentWrappers?: readonly WrapperSpec[];
}

/**
 * The first use of one external command in a file.
 *
 * @internal
 */
export interface HarvestedCommand {
  /** The command name, exactly as the shell would look it up (`jq`, `./build.sh`). */
  readonly name: string;
  /**
   * The `Word` node that names the command at its first use: the command
   * word itself, or for a wrapped command the word after the wrapper
   * (`curl` in `sudo curl x`). Falls back to the whole `CallExpr` in the
   * unexpected case that the word cannot be located.
   */
  readonly node: ShellNode;
  /** The command site of that first use. */
  readonly site: ShellCommandSite;
}

/**
 * Returns every external command `sourceCode` runs, keyed by name, each with
 * its first use. The map iterates in first-use (source) order.
 *
 * A command is every static word in an invocation's wrapper chain (the
 * wrappers and the effective command), excluding:
 *
 * - dynamic words, which name no knowable command;
 * - builtins of the file's dialect (`sourceCode.dialect`);
 * - functions the file defines anywhere.
 *
 * @throws `ShAnalyzeMaxDepthError` (from `sh-ast/analyze`) when the file's
 * nesting exceeds analysis's recursion guard: a partial harvest would miss
 * real commands.
 * @throws `ShAnalyzeInvalidWrapperSpecError` (from `sh-ast/analyze`) when
 * `options.transparentWrappers` contains a malformed entry.
 * @throws Error when the shared harvest reports a parser node that has no
 * view in this file, which would mean the two disagree about the parse.
 * @internal
 */
export function harvestCommands(
  sourceCode: ShellSourceCode,
  options: HarvestCommandsOptions = {},
): ReadonlyMap<string, HarvestedCommand> {
  const file = sourceCode.ast;
  const syntax = syntaxForNode(file);
  if (syntax?.Type !== 'File') {
    throw new TypeError('expected a parsed shell File from this language adapter');
  }
  const index = commandSiteIndexFor(file);
  const usages = harvestEnumeratedCommands(syntax, index.sites, {
    Variant: variantForDialect(sourceCode.dialect),
    ...(options.transparentWrappers === undefined
      ? {}
      : { transparentWrappers: options.transparentWrappers }),
  });
  // `getCommandSites` lists the index's sites in view terms, in the same order.
  const views = sourceCode.getCommandSites();
  const viewSites = new Map<CommandSite, ShellCommandSite>(
    index.sites.map((site, position): [CommandSite, ShellCommandSite] => [site, views[position]]),
  );
  /** Maps a parser record the harvest returned to its node in this file's lint view. */
  const viewOf = (node: Parameters<typeof viewForSyntax>[1]): ShellNode => {
    const view = viewForSyntax(file, node);
    if (view === undefined) throw new Error('harvested node has no view in this file');
    return view;
  };

  const harvested = new Map<string, HarvestedCommand>();
  for (const usage of usages) {
    if (usage.dynamic || harvested.has(usage.name)) continue;
    const site = viewSites.get(usage.site);
    if (site === undefined) throw new Error('harvested command has no site in this file');
    harvested.set(usage.name, { name: usage.name, node: viewOf(usage.node), site });
  }
  return harvested;
}
