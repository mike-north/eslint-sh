import type { File, PositionSnapshot } from 'sh-ast';

/**
 * A hand-built raw parse result: source text, syntax tree and position snapshot.
 * @internal
 */
export interface IBuiltTree {
  readonly source: string;
  readonly file: File;
  readonly positions: PositionSnapshot;
}

/** `a && a && … && a` with the given number of operators. */
export function buildAndChain(links: number): IBuiltTree;
/** `echo $((1 + 1 + … + 1))` with the given number of operators. */
export function buildArithmeticChain(links: number): IBuiltTree;
/** `v=$(a && a && … && a)` with the given number of operators. */
export function buildAndChainInSubstitution(links: number): IBuiltTree;
/** `local v=$(a && a && … && a)` with the given number of operators. */
export function buildAndChainInDeclaration(links: number): IBuiltTree;
/** `f() { v=$(a && a && … && a); }` with the given number of operators. */
export function buildAndChainInFunction(links: number): IBuiltTree;

/**
 * Where and how `buildChainInContext` embeds a chain in a one-line template script.
 * @internal
 */
export interface IChainContext {
  /** The template script holding a two-term chain, and the long script it stands in for. */
  readonly templateSource: string;
  readonly source: string;
  readonly links: number;
  /** Record type holding the chain: `File`, `Block`, `CmdSubst`, `IfClause` or `ArithmExp`. */
  readonly container: string;
  /** Slice field holding the chain's statement (default `Stmts`; `Cond` for an `IfClause`). */
  readonly slice?: string;
  /** Index of the chain's statement in the slice (default 0). */
  readonly index?: number;
  /** Nesting direction (default `left`). */
  readonly side?: 'left' | 'right';
}
/** A deep chain embedded in a small real script, with faithful positions outside the chain. */
export function buildChainInContext(context: IChainContext): IBuiltTree;
