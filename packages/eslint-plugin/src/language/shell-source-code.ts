import { TextSourceCodeBase, VisitNodeStep } from '@eslint/plugin-kit';
import { visitorKeys as shellVisitorKeys } from '@eslint-sh/bridge';
import type { ShFile, ShNode } from '@eslint-sh/bridge';
import type { TraversalStep } from '@eslint/core';
import type { ShellLanguageOptions } from './shell-language-options.js';

/**
 * Narrows an unknown field value to a normalized `ShNode` — used while
 * traversing (see `ShellSourceCode.traverse()` below) to tell an actual
 * child node apart from a scalar field (e.g. `Lit.value: string`) or
 * `undefined`.
 * Deliberately duck-typed (checks only `type`, matching
 * `ShellLanguage.nodeTypeKey`) rather than re-validating the full `ShNode`
 * shape — every value reachable through a `visitorKeys` field on a bridge
 * AST is either a normalized node or absent, by construction of
 * `@eslint-sh/bridge`'s `normalize()`.
 */
function isShNode(value: unknown): value is ShNode {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { type?: unknown }).type === 'string'
  );
}

/**
 * `ShellSourceCode` — the `SourceCode` object ESLint uses to work with a
 * parsed shell file (design/ARCHITECTURE.md, "SourceCode and Language
 * objects"). Extends `@eslint/plugin-kit`'s `TextSourceCodeBase`, which
 * already implements `getLoc`/`getRange`/`getText`/`lines` (both by reading
 * the normalized node's own `loc`/`range` fields — see
 * `@eslint-sh/bridge`'s "Normalized node shape"), `getLocFromIndex`, and
 * `getIndexFromLoc`; this class adds the two members the base class
 * deliberately leaves unimplemented: `traverse()` (base throws "Not
 * implemented") and `getParent()` (base throws "Not implemented", and
 * `getAncestors()` — already implemented generically in terms of
 * `getParent()` — falls out for free).
 *
 * Directive/inline-config support (`getDisableDirectives`,
 * `getInlineConfigNodes`, `applyInlineConfig`) remains explicitly out of
 * scope for this milestone — see design/MILESTONES.md and the issue that
 * introduced this class. Selector-class support (`matchesSelectorClass`,
 * the six launch esquery classes) is implemented on `ShellLanguage` — see
 * `shell-language.ts` and `selector-classes.ts`.
 *
 * @public
 */
export class ShellSourceCode extends TextSourceCodeBase<{
  LangOptions: ShellLanguageOptions;
  RootNode: ShFile;
  SyntaxElementWithLoc: ShNode;
  ConfigNode: never;
}> {
  /**
   * Parent-node lookup populated the first time `traverse()` runs. Keyed by
   * node identity (not by range or any other derived key) so it works even
   * for nodes whose range/loc coincide with another node's (e.g. a
   * single-child wrapper).
   */
  readonly #parents = new WeakMap<ShNode, ShNode>();

  /**
   * Cached traversal steps — the AST never mutates after `parse()` returns
   * it, so `traverse()` only needs to compute this once (mirroring
   * `@eslint/json`'s `JSONSourceCode`).
   */
  #steps: VisitNodeStep[] | undefined;

  /**
   * Returns the parent of `node`, or `undefined` for the root `File` node
   * (or any node visited before `traverse()` has run once). ESLint always
   * calls `traverse()` before any rule can call `getParent`/`getAncestors`,
   * so in practice the map is always populated by the time a rule observes
   * it.
   */
  getParent(node: ShNode): ShNode | undefined {
    return this.#parents.get(node);
  }

  /**
   * Traverses the AST pre-order, yielding a `VisitNodeStep` on node enter
   * (`phase: 1`) and another on node exit (`phase: 2`) for every node —
   * exactly the two-phase shape `@eslint/json`/`@eslint/css` produce, which
   * is what lets rule listeners use `NodeType` and `NodeType:exit` esquery
   * selectors. Children are discovered via `@eslint-sh/bridge`'s generated,
   * frozen `visitorKeys` table (per node `type`) — **not** structurally
   * (contrast `@eslint-sh/bridge`'s own `walk()`, which deliberately walks
   * structurally so its correctness never depends on that table) — because
   * ESLint's traversal contract is defined in terms of a language's
   * declared `visitorKeys`, and this class's whole job is to honor that
   * contract for shell ASTs.
   */
  traverse(): Iterable<TraversalStep> {
    if (this.#steps) {
      return this.#steps.values();
    }

    const steps: VisitNodeStep[] = [];
    this.#steps = steps;

    const visit = (node: ShNode, parent: ShNode | undefined): void => {
      if (parent) {
        this.#parents.set(node, parent);
      }
      steps.push(new VisitNodeStep({ target: node, phase: 1, args: [node, parent] }));

      const keys = shellVisitorKeys[node.type] ?? [];
      for (const key of keys) {
        const value = node[key];
        if (Array.isArray(value)) {
          for (const child of value) {
            if (isShNode(child)) {
              visit(child, node);
            }
          }
        } else if (isShNode(value)) {
          visit(value, node);
        }
      }

      steps.push(new VisitNodeStep({ target: node, phase: 2, args: [node, parent] }));
    };

    visit(this.ast, undefined);

    return steps.values();
  }
}
