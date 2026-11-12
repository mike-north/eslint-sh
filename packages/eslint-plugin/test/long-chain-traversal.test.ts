/**
 * A very long left-nested chain must not overflow the stack anywhere on the lint
 * path: view projection, ESLint's traversal steps, `walkShell`, printed-fix
 * copies and rule visitors.
 *
 * sh-ast refuses a very long `a && b && …` list or `1 + 2 + …` expression with a
 * typed nesting-limit error today, so these tests build the deep left-nested trees
 * a parser accepting long chains would return (one `BinaryCmd` or `BinaryArithm`
 * per link) by hand, see `deep-chains.mjs`, and run the lint path over them in a
 * child process against the built package, so a stack overflow ends the child and
 * not the test runner. Each shape in the table below names the real input it
 * stands in for. When a parser that accepts long chains is available, an
 * end-to-end test over real source belongs beside this one.
 *
 * Expected node counts are derived by hand from the tree shapes in
 * `deep-chains.mjs`, not from program output.
 *
 * @see https://eslint.org/docs/latest/extend/languages
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const probe = join(dirname(fileURLToPath(import.meta.url)), 'deep-chain-probe.mjs');

/** Links per chain: above the ~1,000-link depth where recursive code overflows V8's stack. */
const LINKS = 10_000;

/** Runs the child-process probe and returns its JSON line, failing with its stderr otherwise. */
function runProbe(shape: string, operation: string, rule?: string): unknown {
  const result = spawnSync(
    process.execPath,
    [probe, shape, String(LINKS), operation, ...(rule === undefined ? [] : [rule])],
    { encoding: 'utf8', timeout: 90_000 },
  );
  if (result.status !== 0) {
    throw new Error(
      `probe ${shape}/${operation} exited ${String(result.status)} (signal ${String(result.signal)}): ${result.stderr.slice(0, 600)}`,
    );
  }
  return JSON.parse(result.stdout.trim().split('\n').at(-1) ?? '');
}

/**
 * Each row: the shape a hand-built tree stands in for, and the node total
 * counted by hand. With L links:
 *
 * - `a && a && … && a`: File 1, Stmts 2L+1, BinaryCmd L, and L+1 leaf commands of
 *   CallExpr + Word + Lit = 3(L+1), so 6L+5.
 * - `echo $((1 + … + 1))`: File, Stmt, CallExpr, `echo` Word + Lit, argument Word,
 *   ArithmExp = 7; BinaryArithm L; L+1 leaves of Word + Lit = 2(L+1); so 3L+9.
 * - `v=$(a && … && a)`: the `&&` chain's 6L+5 nodes plus the enclosing Stmt,
 *   CallExpr, Assign, its name Lit, its value Word and the CmdSubst = 6; so 6L+11
 *   (the chain's own File is counted once).
 */
const shapes: readonly (readonly [string, string, number, string])[] = [
  ['and', 'BinaryCmd', 6 * LINKS + 5, 'a flat `a && a && … && a` command list'],
  ['arithmetic', 'BinaryArithm', 3 * LINKS + 9, 'a flat `$((1 + 1 + … + 1))` expression'],
  ['substitution', 'BinaryCmd', 6 * LINKS + 11, 'a long list inside `$( … )`'],
];

describe('long left-nested chains (child process, 10,000 links)', () => {
  it.each(shapes)(
    '%s: projects the whole view tree',
    (shape) => {
      expect(runProbe(shape, 'view')).toEqual({ nested: LINKS });
    },
    120_000,
  );

  it.each(shapes)(
    '%s: ESLint traversal steps enter and exit every node once',
    (shape, _n, total) => {
      // Every node but the root has a parent; enter and exit counts match.
      expect(runProbe(shape, 'traverse')).toEqual({
        enter: total,
        exit: total,
        parented: total - 1,
      });
    },
    120_000,
  );

  it.each(shapes)(
    '%s: walkShell visits every node once',
    (shape, _n, total) => {
      expect(runProbe(shape, 'walk')).toEqual({ visited: total });
    },
    120_000,
  );

  it.each(shapes)(
    '%s: getEditableSyntax copies the whole subtree',
    (shape) => {
      expect(runProbe(shape, 'clone')).toEqual({
        sameObject: false,
        copiedDepth: LINKS,
        originalDepth: LINKS,
      });
    },
    120_000,
  );

  it.each(shapes)(
    '%s: a rule visitor sees every link and its parent',
    (shape) => {
      expect(runProbe(shape, 'lint')).toEqual({ nested: LINKS, parentLinks: LINKS, messages: [] });
    },
    120_000,
  );

  it('a declaration whose substitution holds the chain is still reported by no-masked-exit-status', () => {
    // `local v=$(…)` masks the substitution's status (SC2155): exactly one report.
    expect(runProbe('declaration', 'rules', 'no-masked-exit-status')).toEqual({
      'no-masked-exit-status': ['sh/no-masked-exit-status'],
    });
  }, 120_000);

  it('a global assignment in a function whose value holds the chain is still reported by prefer-local', () => {
    expect(runProbe('function', 'rules', 'prefer-local')).toEqual({
      'prefer-local': ['sh/prefer-local'],
    });
  }, 120_000);
});
