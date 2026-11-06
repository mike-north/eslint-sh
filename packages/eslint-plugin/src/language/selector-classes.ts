/**
 * Classifies lint-view nodes structurally for esquery selectors. Membership
 * describes shell constructs without resolving command names or running analysis.
 */
import type { Node } from 'sh-ast';
import type { ShellNode as ShNode } from './syntax-view.js';

/**
 * Candidate node types for the six launch esquery selector classes
 * `ShellLanguage.matchesSelectorClass` implements. `:command` additionally
 * requires a command word: a `CallExpr` with nonempty `args` has a command
 * site, including when that word is dynamic. Assignment-only calls such as
 * `FOO=1` have no site; consumers wanting every call select `CallExpr` directly.
 * Keys are the *bare* class name —
 * esquery strips the leading `:` before invoking a language's
 * `matchesSelectorClass` (confirmed against `esquery`'s own `case 'class'`
 * matcher, which calls `options.matchClass(selector.name, node, ancestry)`
 * with `selector.name` already colon-free) — so a selector written as
 * `:command` calls this table with `"command"`, not `":command"`.
 *
 * `:loop` intentionally matches only `ForClause` and `WhileClause` — the
 * two loop *statement* nodes in the upstream syntax schema. `CStyleLoop`
 * is deliberately excluded from `:loop`: it is `ForClause.loop`'s nested
 * C-style arithmetic header (`init`/`cond`/`post`), not a
 * loop statement in its own right. A `for ((i=0;i<3;i++))` loop's outer
 * node is still `ForClause`, so `:loop` already reaches every C-style loop
 * without needing to include `CStyleLoop` itself.
 *
 * `as const satisfies Record<string, readonly Node['Type'][]>`
 * pins every listed node type to a real member of the parser's generated
 * type union — a typo or a since-renamed node type here is a compile error,
 * not a silent no-op match.
 *
 * @public
 */
export const SELECTOR_CLASS_NODE_TYPES = {
  command: ['CallExpr'],
  loop: ['ForClause', 'WhileClause'],
  conditional: ['IfClause', 'CaseClause'],
  expansion: ['ParamExp', 'CmdSubst', 'ArithmExp', 'ProcSubst'],
  quoted: ['SglQuoted', 'DblQuoted'],
  function: ['FuncDecl'],
} as const satisfies Record<string, readonly Node['Type'][]>;

/**
 * The six launch class names, bare (no leading `:`) — see
 * {@link SELECTOR_CLASS_NODE_TYPES}.
 *
 * @public
 */
export type SelectorClassName = keyof typeof SELECTOR_CLASS_NODE_TYPES;

/** Candidate types are shared across matches; command-word presence is checked per node. */
const nodeTypesByClassName: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  Object.entries(SELECTOR_CLASS_NODE_TYPES).map(([className, nodeTypes]) => [
    className,
    new Set<string>(nodeTypes),
  ]),
);

/**
 * Implements the matching behavior behind `ShellLanguage.matchesSelectorClass`
 * (`@eslint/core`'s `Language.matchesSelectorClass`): `true` when `node`'s
 * construct belongs to the named launch class, `false` for every other node
 * type (including the five other launch classes' node types) and for any
 * unrecognized `className` (a class name this language does not define —
 * per the `Language` contract, an unknown class simply never matches,
 * rather than throwing).
 *
 * @public
 */
export function matchesSelectorClass(className: string, node: ShNode): boolean {
  // A command site exists exactly when a call has a command word. Its name
  // need not be statically known, and assignments before it do not remove it.
  if (className === 'command') {
    return node.type === 'CallExpr' && node.args.length > 0;
  }
  return nodeTypesByClassName.get(className)?.has(node.type) ?? false;
}
