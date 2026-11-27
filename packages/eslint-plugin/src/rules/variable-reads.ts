import type { ShellNode } from '../language/syntax-view.js';
import type { ShellSourceCode } from '../language/shell-source-code.js';

/**
 * Whether `text` mentions `name` as a whole identifier.
 * @internal
 */
export function mentionsIdentifier(text: string, name: string): boolean {
  return new RegExp(`(?<![A-Za-z0-9_])${name}(?![A-Za-z0-9_])`, 'u').test(text);
}

/**
 * Whether evaluating a single syntax node can read any of the given names.
 * @internal
 */
export function readsNameHere(
  node: ShellNode,
  names: readonly string[],
  sourceCode: ShellSourceCode,
): boolean {
  if (node.type === 'ParamExp') {
    if (node.excl) return true;
    const param = node.param?.value;
    if (param !== undefined && names.includes(param)) return true;
    if (node.index !== undefined) {
      const indexText = sourceCode.text.slice(node.index.range[0], node.index.range[1]);
      if (names.some((name) => mentionsIdentifier(indexText, name))) return true;
    }
  }
  if (node.type === 'ArithmExp' || node.type === 'ArithmCmd') {
    const arithmetic = sourceCode.text.slice(node.range[0], node.range[1]);
    if (names.some((name) => mentionsIdentifier(arithmetic, name))) return true;
  }
  return false;
}
