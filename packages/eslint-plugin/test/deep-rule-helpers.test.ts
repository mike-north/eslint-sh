/**
 * Rule helpers whose deep inputs cannot go through a lint run, tested directly.
 *
 * - `isStatusChecked` climbs from a statement through every enclosing construct
 *   that passes its exit status along. A right-nested list (`a || (b || (… cd d))`)
 *   passes the status up one level per link. The rule's lint path cannot carry
 *   such a tree to depth: the command inventory it loads refuses structural
 *   nesting beyond a few hundred levels. So the exported function runs over a
 *   hand-built parent chain of that shape, 100,000 links deep.
 * - `containsCommandSubstitution` searches a declaration value. A long
 *   arithmetic expression is the only value that nests deeply, and the command
 *   inventory the rule loads overflows its own stack on arithmetic chains of a
 *   few thousand terms, so the helper runs over a projected 100,000-term
 *   expression directly.
 *
 * @see https://www.gnu.org/software/bash/manual/html_node/Lists.html
 * @see https://www.gnu.org/software/bash/manual/html_node/Shell-Arithmetic.html
 */
import { describe, expect, it } from 'vitest';
import { adaptSyntaxFile } from '../src/language/syntax-view.js';
import type { ShellNode, ShellNodeOf } from '../src/language/syntax-view.js';
import { containsCommandSubstitution } from '../src/rules/no-masked-exit-status.js';
import { isStatusChecked } from '../src/rules/no-unchecked-cd.js';
import { buildChainInContext } from './deep-chains.mjs';

const OR_OP = 12;
const LINKS = 100_000;

/**
 * Builds `stmt₀` as the right side of `stmt₁ = (x || stmt₀)`, itself the right
 * side of `stmt₂`, and so on for `LINKS` levels, with the outermost statement
 * held by `top`. Returns the innermost statement and its parent lookup.
 */
function rightNestedList(top: (outermost: ShellNode) => ShellNode): {
  innermost: ShellNodeOf<'Stmt'>;
  parentOf: (node: ShellNode) => ShellNode | undefined;
} {
  const parents = new Map<ShellNode, ShellNode>();
  const stmt = (): ShellNodeOf<'Stmt'> => ({ type: 'Stmt', background: false }) as never;
  const innermost = stmt();
  let current = innermost;
  for (let link = 0; link < LINKS; link++) {
    const left = stmt();
    const binary = { type: 'BinaryCmd', op: OR_OP, x: left, y: current } as unknown as ShellNode;
    const outer = stmt();
    parents.set(current, binary);
    parents.set(left, binary);
    parents.set(binary, outer);
    current = outer;
  }
  parents.set(current, top(current));
  return { innermost, parentOf: (node) => parents.get(node) };
}

describe('isStatusChecked over a deep right-nested list', () => {
  it('is checked when the outermost statement is an `if` condition', () => {
    const { innermost, parentOf } = rightNestedList(
      (outermost) => ({ type: 'IfClause', cond: [outermost] }) as unknown as ShellNode,
    );
    expect(isStatusChecked(innermost, parentOf)).toBe(true);
  });

  it('is unchecked when the outermost statement sits directly in the file', () => {
    const { innermost, parentOf } = rightNestedList(
      () => ({ type: 'File', stmts: [] }) as unknown as ShellNode,
    );
    expect(isStatusChecked(innermost, parentOf)).toBe(false);
  });
});

describe('containsCommandSubstitution over a deep arithmetic chain', () => {
  /** Projects `export v=$(( … + 1 + 1 ))` with `leaf` as its leftmost, deepest term. */
  function value(leaf: string): ShellNode {
    const built = buildChainInContext({
      templateSource: `export v=$(( ${leaf} + 1 ))\n`,
      source: `export v=$(( ${leaf} ${'+ 1 '.repeat(LINKS)}))\n`,
      links: LINKS,
      container: 'ArithmExp',
    });
    return adaptSyntaxFile(built.file, built.source, built.positions);
  }

  it('finds a substitution at the deepest left term', () => {
    expect(containsCommandSubstitution(value('$(c)'))).toBe(true);
  }, 60_000);

  it('finds none in an expression without one', () => {
    expect(containsCommandSubstitution(value('1'))).toBe(false);
  }, 60_000);
});
