/**
 * Bridges command-level questions from ESLint view identity back to faithful
 * syntax. `sh-ast/analyze` owns what a command invocation is and which command
 * it runs; this module only builds the per-file index of the `CommandSite`s
 * analysis reports and maps a lint `CallExpr` to its raw syntax node, so every
 * rule gets the analysis answer rather than a local reinterpretation.
 */
import { enumerateCommands } from 'sh-ast/analyze';
import type { CallExpr, CommandSite } from 'sh-ast/analyze';
import { syntaxForNode } from './syntax-view.js';
import type { ShellFile, ShellNode } from './syntax-view.js';

/**
 * Every command site in one parsed file, keyed by the raw `CallExpr` object
 * analysis reports as `CommandSite.node`. A `CallExpr` with no entry invokes
 * no command (an assignment-only statement such as `FOO=1`).
 * @internal
 */
export type CommandSiteIndex = ReadonlyMap<CallExpr, CommandSite>;

/**
 * Builds the {@link CommandSiteIndex} for a whole parsed file with a single
 * `enumerateCommands` call over the file's original syntax. Each site's
 * `node` is the parser's own `CallExpr` object, the same object the lint view
 * associates with its projected `CallExpr`, so lookups are by identity.
 *
 * Building a `CommandSite` by hand instead would duplicate analysis's choices
 * about which words form argv and how they resolve, which is exactly the drift
 * this bridge exists to prevent.
 *
 * @throws TypeError when `file` has no associated parsed syntax.
 * @throws `ShAnalyzeMaxDepthError` (from `sh-ast/analyze`) when the file's
 * nesting exceeds analysis's recursion guard. It propagates unchanged: a
 * partial index would silently omit real commands, so callers fail closed.
 * @internal
 */
export function buildCommandSiteIndex(file: ShellFile): CommandSiteIndex {
  const syntax = syntaxForNode(file);
  if (syntax?.Type !== 'File') {
    throw new TypeError('expected a parsed shell File from this language adapter');
  }
  return new Map(enumerateCommands(syntax).map((site) => [site.node, site]));
}

/**
 * Returns the parser's own `CallExpr` behind a lint `CallExpr`.
 *
 * @throws TypeError when `callExpr` is not a parsed `CallExpr` from this
 * language adapter (a fabricated or synthetic view node has no syntax).
 * @internal
 */
export function rawCallExprFor(callExpr: ShellNode): CallExpr {
  const syntax = syntaxForNode(callExpr);
  if (syntax?.Type !== 'CallExpr') {
    throw new TypeError('expected a parsed shell CallExpr from this language adapter');
  }
  return syntax;
}
