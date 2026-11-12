/**
 * `isStatusChecked` climbs from a statement through every enclosing construct
 * that passes its exit status along. A right-nested list (`a || (b || (… cd d))`)
 * passes the status up one level per link, so the climb must be a loop.
 *
 * The rule's own lint path cannot carry such a tree to depth: the command
 * inventory it loads refuses structural nesting beyond a few hundred levels
 * (a limit outside this package). So the exported function is exercised
 * directly, over a hand-built parent chain whose shape is the right-nested list
 * above, 100,000 links deep.
 *
 * @see https://www.gnu.org/software/bash/manual/html_node/Lists.html
 */
import { describe, expect, it } from 'vitest';
import { isStatusChecked } from '../src/rules/no-unchecked-cd.js';
import type { ShellNode, ShellNodeOf } from '../src/language/syntax-view.js';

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
