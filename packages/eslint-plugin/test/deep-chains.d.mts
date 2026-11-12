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
