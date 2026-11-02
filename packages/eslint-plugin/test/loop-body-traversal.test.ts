/**
 * Regression test for https://github.com/mike-north/eslint-sh/issues/27: the
 * previous in-repo bridge package left `ForClause.do`/`WhileClause.do` (the
 * loop body) unpopulated, so a rule's visitor never descended into a loop
 * body — `ShellSourceCode.traverse()` walked `ForClause`/`WhileClause` but
 * never reached the `CallExpr` nodes nested inside `do ... done`. This test
 * drives the plugin's *real* traversal machinery (a real `Linter.verify()`
 * with `language: "sh/sh"`, exactly as `test/integration.test.ts` does for
 * nested-call traversal) over a `for` and a `while` loop and asserts the
 * `CallExpr` for the `echo` call inside each loop body is actually visited.
 * Against the pre-fix in-repo bridge this would fail (the loop body's
 * `CallExpr` would never be visited); the fix is inherited from the
 * registry `sh-ast` dependency (sh-ast#2), which correctly populates the
 * loop body.
 *
 * @see design/ARCHITECTURE.md — "SourceCode and Language objects"
 */
import { describe, expect, it } from 'vitest';
import type { ShellNode as ShNode } from '../src/index.js';
import { verifyShell } from './helpers.js';

/** Best-effort literal command name for a `CallExpr`: the text of its first
 * arg iff that arg is a single statically-known `Lit` (good enough for
 * these fixtures' `true`/`echo` calls; not a general-purpose resolver). */
function commandName(callExpr: ShNode): string | null {
  const args = callExpr.args as ShNode[] | undefined;
  const firstArg = args?.[0];
  const parts = (firstArg?.parts as ShNode[] | undefined) ?? [];
  if (parts.length === 1 && parts[0]?.type === 'Lit') {
    return String(parts[0].value);
  }
  return null;
}

interface CallExprVisit {
  readonly command: string | null;
  readonly ancestorTypes: readonly string[];
}

/**
 * A tiny probe rule (same shape as `test/integration.test.ts`'s
 * `litProbeRule`) used purely to observe which `CallExpr` nodes
 * `ShellSourceCode.traverse()` actually visits, and to capture each one's
 * command name plus ancestor chain so we can confirm it was reached
 * *through* the loop clause rather than by some other path.
 */
function makeCallExprProbeRule(visits: CallExprVisit[]) {
  return {
    create(context: { sourceCode: { getAncestors: (node: ShNode) => ShNode[] } }) {
      return {
        CallExpr(node: ShNode) {
          visits.push({
            command: commandName(node),
            ancestorTypes: context.sourceCode.getAncestors(node).map((n) => n.type),
          });
        },
      };
    },
  };
}

function visitCallExprs(source: string): CallExprVisit[] {
  const visits: CallExprVisit[] = [];
  const messages = verifyShell(source, {
    plugins: { probe: { rules: { 'call-expr-probe': makeCallExprProbeRule(visits) } } },
    rules: { 'probe/call-expr-probe': 'error' },
  });
  // No parse errors — these are well-formed fixtures.
  expect(messages.some((m) => m.fatal)).toBe(false);
  return visits;
}

describe('loop-body traversal through the plugin (regression for eslint-sh#27)', () => {
  it('visits the CallExpr for echo inside a for-loop body', () => {
    const visits = visitCallExprs('for i in 1 2 3; do echo $i; done');

    // Exactly one CallExpr — the `echo $i` call inside the loop body.
    // Pre-fix, ForClause.do was unpopulated, so this array would be empty.
    expect(visits).toHaveLength(1);
    expect(visits[0]?.command).toBe('echo');
    // Reached by descending File -> Stmt -> ForClause -> Stmt(body) ->
    // CallExpr — ForClause must be among the ancestors for this to prove
    // loop-body descent specifically, not some other traversal path.
    expect(visits[0]?.ancestorTypes).toContain('ForClause');
    expect(visits[0]?.ancestorTypes[0]).toBe('File');
  }, 10_000);

  it('visits the CallExpr for echo inside a while-loop body', () => {
    const visits = visitCallExprs('while true; do echo hi; done');

    // Two CallExpr nodes: `true` (WhileClause.cond) and `echo hi`
    // (WhileClause.do, the loop body). Pre-fix, WhileClause.do was
    // unpopulated, so only `true` would ever be visited.
    const commands = visits.map((v) => v.command);
    expect(commands).toEqual(['true', 'echo']);

    const bodyVisit = visits.find((v) => v.command === 'echo');
    expect(bodyVisit?.ancestorTypes).toContain('WhileClause');
    expect(bodyVisit?.ancestorTypes[0]).toBe('File');
  }, 10_000);
});
