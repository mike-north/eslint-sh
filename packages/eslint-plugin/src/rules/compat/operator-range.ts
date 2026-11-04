/**
 * Where an operator token sits in the source, for the compat rules that
 * report one operator of a larger node (`|&` in a pipeline, `;&` ending a
 * `case` branch) rather than the whole node.
 *
 * The lint view keeps no positions of its own, so the position is the
 * parser's `OpPos` on the node's original record, converted to a UTF-16
 * index of this file's text.
 */
import type { SyntaxPos } from 'sh-ast';
import type { ShellSourceCode } from '../../language/shell-source-code.js';
import type { ShellNode } from '../../language/syntax-view.js';

/**
 * The `[start, end)` UTF-16 range of `operator` at `node`'s `OpPos`, or
 * `undefined` when the record has no valid `OpPos` or the text there is not
 * `operator`.
 *
 * @internal
 */
export function operatorRange(
  sourceCode: ShellSourceCode,
  node: ShellNode,
  operator: string,
): [number, number] | undefined {
  const syntax = sourceCode.getSyntax(node) as { readonly OpPos?: SyntaxPos } | undefined;
  const pos = syntax?.OpPos;
  if (pos?.IsValid !== true) return undefined;
  const start = sourceCode.getIndexFromSyntaxPos(pos);
  return sourceCode.text.startsWith(operator, start) ? [start, start + operator.length] : undefined;
}
