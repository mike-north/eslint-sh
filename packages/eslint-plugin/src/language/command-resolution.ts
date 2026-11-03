/**
 * Bridges command-level questions from ESLint view identity back to faithful
 * syntax. `sh-ast/analyze` owns what a command invocation is and which command
 * it runs; this module only maps a lint `CallExpr` to the `CommandSite` that
 * analysis describes for the same parsed node, so every rule gets the analysis
 * answer rather than a local reinterpretation.
 */
import { enumerateCommands } from 'sh-ast/analyze';
import type { CommandSite } from 'sh-ast/analyze';
import { syntaxForNode } from './syntax-view.js';
import type { ShellNode } from './syntax-view.js';

/**
 * Returns the `sh-ast/analyze` `CommandSite` for a parsed lint `CallExpr`, or
 * `undefined` when that `CallExpr` invokes no command at all (an
 * assignment-only statement such as `FOO=bar`, which analysis does not treat
 * as a command site).
 *
 * The site comes from `enumerateCommands` over the `CallExpr`'s own syntax
 * subtree, selected by node identity. Building the site here by hand would
 * duplicate analysis's choices about which words form argv and how they are
 * resolved, which is exactly the drift this bridge exists to prevent.
 *
 * @throws TypeError when `callExpr` is not a parsed `CallExpr` from this
 * language adapter (a fabricated or synthetic view node has no syntax to
 * analyze).
 * @throws `ShAnalyzeMaxDepthError` (from `sh-ast/analyze`) when the command's
 * nested structure exceeds analysis's recursion guard.
 * @internal
 */
export function commandSiteFor(callExpr: ShellNode): CommandSite | undefined {
  const syntax = syntaxForNode(callExpr);
  if (syntax?.Type !== 'CallExpr') {
    throw new TypeError('expected a parsed shell CallExpr from this language adapter');
  }
  return enumerateCommands(syntax).find((site) => site.node === syntax);
}
