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
function runProbe(
  shape: string,
  operation: string,
  rule?: string,
  extra: readonly string[] = [],
  links = LINKS,
): unknown {
  const result = spawnSync(
    process.execPath,
    [probe, shape, String(links), operation, ...(rule === undefined ? [] : [rule]), ...extra],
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

/** What the probe reports for one rule over a deep tree: its reports and the suggestions on each. */
type Outcome = readonly { ruleId: string; fatal: boolean; suggestions: readonly string[] }[];

/** Lints a deep tree with one rule and returns the detailed outcome of that rule. */
function lintDeep(shape: string, rule: string, languageOptions = '{}', links = LINKS): Outcome {
  const outcomes = runProbe(shape, 'rules', rule, ['detail', languageOptions], links) as Record<
    string,
    Outcome
  >;
  return outcomes[rule];
}

const report = (ruleId: string, suggestions: readonly string[]): Outcome[number] => ({
  ruleId,
  fatal: false,
  suggestions,
});

/**
 * Each converted rule helper, pinned on its own. Every test builds the deep
 * input so that the helper has to reach the deepest node of a 10,000-link tree
 * to give the answer derived below, so the helper fails (a `RangeError`
 * surfaces as a thrown probe) if it is recursive per tree level again. The tree
 * sits in a real one-line script; nodes outside the chain keep their real
 * positions (see `buildChainInContext`).
 *
 * Expected outcomes, from each rule's documented behaviour:
 *
 * - `no-masked-exit-status` reports a declaration builtin whose value holds a
 *   command substitution, and attaches the split suggestion only when the
 *   split is equivalent. A lone `export` operand gets `assignThenExport`.
 *   The suggestion is withheld when another operand's name is read by the
 *   value, or when the value may run code the rule cannot read (`eval`, or a
 *   function defined in the file) and the declaration has more than one
 *   operand.
 * - `prefer-local` reports a function-body assignment with no `local`
 *   declaration of that name in the function.
 * - `compat/no-nounset-empty-array` reports a whole-array expansion under
 *   `set -u` unless an earlier statement proves the array is non-empty.
 */
describe('converted rule helpers over deep inputs (child process, 10,000 links unless noted)', () => {
  const MASKED = 'no-masked-exit-status';

  it('containsCommandSubstitution: finds a substitution at the deepest left leaf of an arithmetic chain', () => {
    // `export v=$(( $(c) + 1 + … + 1 ))`: the only substitution is the leftmost, deepest leaf.
    // 4,000 links, not 10,000: the command inventory the rule loads with overflows its own
    // stack on arithmetic chains of 5,000 terms or more, which is outside this package. A
    // recursive helper already overflows at 4,000.
    expect(lintDeep('helper:containsCommandSubstitution', MASKED, '{}', 4_000)).toEqual([
      report('sh/no-masked-exit-status', ['assignThenExport']),
    ]);
  }, 120_000);

  it('readsAnyName: finds the read of `w` at the deepest leaf, so the split is withheld', () => {
    // `export v=$(echo $w && … ) w=1`: the value reads the sibling operand `w`.
    expect(lintDeep('helper:readsAnyName', MASKED)).toEqual([
      report('sh/no-masked-exit-status', []),
    ]);
  }, 120_000);

  it('runsUnseenCode: finds `eval` at the deepest leaf, so the split is withheld', () => {
    // `export v=$(eval x && … ) w=1`: two operands, and `eval` may read `w`.
    expect(lintDeep('helper:runsUnseenCode', MASKED)).toEqual([
      report('sh/no-masked-exit-status', []),
    ]);
  }, 120_000);

  it('readsAnyName and runsUnseenCode: a whole deep tree with neither leaves the split offered', () => {
    // `export v=$(echo x && … ) w=1`: nothing reads `w` and nothing runs unseen code.
    expect(lintDeep('helper:runsUnseenCode-control', MASKED)).toEqual([
      report('sh/no-masked-exit-status', ['assignThenExport']),
    ]);
  }, 120_000);

  it('collectFunctionNames: sees a function defined at the deepest leaf, so a call to it counts as unseen code', () => {
    // `{ h() { :; }; } && c && … ; export v=$(h) w=1`: `h` is defined only at the deepest leaf.
    expect(lintDeep('helper:collectFunctionNames', MASKED)).toEqual([
      report('sh/no-masked-exit-status', []),
    ]);
  }, 120_000);

  it('scopeBindings: finds a `local v` at the deepest leaf of the function body, so `v=1` is not reported', () => {
    // `f() { local v && c && … ; v=1; }`
    expect(lintDeep('helper:scopeBindings', 'prefer-local')).toEqual([]);
  }, 120_000);

  it('scopeBindings: without the deep `local`, the assignment is reported', () => {
    expect(lintDeep('helper:scopeBindings-control', 'prefer-local')).toEqual([
      report('sh/prefer-local', []),
    ]);
  }, 120_000);

  it('entry: a non-empty proof from `a=(x)` reaches the expansion at the deepest left leaf', () => {
    // `set -u; a=(x); echo "${a[@]}" && echo y && …`: the expansion starts the list, so it has the list's entry facts.
    expect(
      lintDeep('helper:entry', 'compat/no-nounset-empty-array', '{"minBashVersion":"3.2"}'),
    ).toEqual([]);
  }, 120_000);

  it('entry: without the proof the same expansion is reported', () => {
    expect(
      lintDeep('helper:entry-control', 'compat/no-nounset-empty-array', '{"minBashVersion":"3.2"}'),
    ).toEqual([report('sh/compat/no-nounset-empty-array', ['guardExpansion'])]);
  }, 120_000);

  it('term (no-test-v): a run of 100,000 `!` arguments before `-v x` still reads `-v` as the operator', () => {
    // `test ! ! … ! -v x`: a run of negations applies to the one term after it, here `-v x`.
    expect(
      runProbe('source', 'bangs', 'compat/no-test-v', ['{"minBashVersion":"3.2"}'], 100_000),
    ).toEqual([{ ruleId: 'sh/compat/no-test-v', fatal: false, messageId: 'testV' }]);
  }, 120_000);
});
