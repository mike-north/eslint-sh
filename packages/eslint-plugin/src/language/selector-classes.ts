import type { ShNode, ShNodes } from '@eslint-sh/bridge';

/**
 * The six launch esquery selector classes `ShellLanguage.matchesSelectorClass`
 * implements (design/ARCHITECTURE.md, "SourceCode and Language objects";
 * the issue that introduced this module). Keys are the *bare* class name —
 * esquery strips the leading `:` before invoking a language's
 * `matchesSelectorClass` (confirmed against `esquery`'s own `case 'class'`
 * matcher, which calls `options.matchClass(selector.name, node, ancestry)`
 * with `selector.name` already colon-free) — so a selector written as
 * `:command` calls this table with `"command"`, not `":command"`.
 *
 * `:loop` intentionally matches only `ForClause` and `WhileClause` — the
 * two loop *statement* nodes, exactly as the bridge's generated schema
 * names them (`packages/bridge/generated/visitor-keys.js`), even though
 * design/ARCHITECTURE.md's prose shorthand says "For/While". `CStyleLoop`
 * is deliberately excluded from `:loop`: it is `ForClause.loop`'s nested
 * C-style arithmetic header (`init`/`cond`/`post` — see
 * `packages/bridge/generated/node-types.d.ts`'s `ShCStyleLoopNode`), not a
 * loop statement in its own right. A `for ((i=0;i<3;i++))` loop's outer
 * node is still `ForClause`, so `:loop` already reaches every C-style loop
 * without needing to include `CStyleLoop` itself.
 *
 * `as const satisfies Record<string, readonly ShNodes.ShNodeTypeName[]>`
 * pins every listed node type to a real member of the bridge's generated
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
} as const satisfies Record<string, readonly ShNodes.ShNodeTypeName[]>;

/**
 * The six launch class names, bare (no leading `:`) — see
 * {@link SELECTOR_CLASS_NODE_TYPES}.
 *
 * @public
 */
export type SelectorClassName = keyof typeof SELECTOR_CLASS_NODE_TYPES;

const nodeTypesByClassName: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  Object.entries(SELECTOR_CLASS_NODE_TYPES).map(([className, nodeTypes]) => [
    className,
    new Set<string>(nodeTypes),
  ]),
);

/**
 * Implements the matching behavior behind `ShellLanguage.matchesSelectorClass`
 * (`@eslint/core`'s `Language.matchesSelectorClass`): `true` when `node`'s
 * `type` belongs to the named launch class, `false` for every other node
 * type (including the five other launch classes' node types) and for any
 * unrecognized `className` (a class name this language does not define —
 * per the `Language` contract, an unknown class simply never matches,
 * rather than throwing).
 *
 * @public
 */
export function matchesSelectorClass(className: string, node: ShNode): boolean {
  return nodeTypesByClassName.get(className)?.has(node.type) ?? false;
}
