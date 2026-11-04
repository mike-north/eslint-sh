/**
 * Tests for the soak compare mode's logic, on hand-written results. The soak
 * itself needs the network and minutes of CPU, so it is not part of CI; the
 * comparison it feeds is, and these inputs pin its behavior.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareResults, formatReport } from './compare.mjs';

/** A finding of `ruleId` in `path` at `line` under config `run`. */
const finding = (ruleId, path, line, run = 'recommended') => ({
  run,
  path,
  inScope: true,
  dialect: 'bash',
  ruleId,
  line,
  column: 1,
  endLine: line,
  endColumn: 5,
  message: `${ruleId} here`,
  fix: false,
  suggestions: 0,
});

/** A results value with the given overrides over an empty, one-project run. */
const results = (overrides = {}) => ({
  projects: [{ name: 'proj', commit: 'abc', files: 2 }],
  files: 2,
  findings: [],
  parseFailures: [],
  crashes: [],
  fixFailures: [],
  crlfMismatches: [],
  ...overrides,
});

test('identical runs match, whatever order the records are in', () => {
  const a = results({
    findings: [finding('sh/no-eval', 'proj/a.sh', 3), finding('sh/no-eval', 'proj/b.sh', 9)],
  });
  const b = results({
    findings: [finding('sh/no-eval', 'proj/b.sh', 9), finding('sh/no-eval', 'proj/a.sh', 3)],
  });
  const comparison = compareResults(a, b);
  assert.equal(comparison.equal, true);
  assert.equal(formatReport(comparison), 'the runs match\n');
});

test('an added finding is reported under its config and rule with file and line', () => {
  const before = results();
  const after = results({ findings: [finding('sh/no-eval', 'proj/a.sh', 3, 'bash-3.2')] });
  const comparison = compareResults(before, after);
  assert.equal(comparison.equal, false);
  assert.equal(comparison.groups.length, 1);
  const [group] = comparison.groups;
  assert.deepEqual(
    [group.category, group.config, group.rule, group.added.length, group.removed.length],
    ['findings', 'bash-3.2', 'sh/no-eval', 1, 0],
  );
  assert.equal(
    formatReport(comparison),
    '[bash-3.2] findings for sh/no-eval: +1 -0\n  + proj/a.sh:3:1 sh/no-eval here\n',
  );
});

test('a removed finding is reported, and one rule does not mask another', () => {
  const before = results({
    findings: [finding('sh/no-eval', 'proj/a.sh', 3), finding('sh/prefer-local', 'proj/a.sh', 7)],
  });
  const after = results({ findings: [finding('sh/prefer-local', 'proj/a.sh', 7)] });
  const comparison = compareResults(before, after);
  assert.equal(
    formatReport(comparison),
    '[recommended] findings for sh/no-eval: +0 -1\n  - proj/a.sh:3:1 sh/no-eval here\n',
  );
});

test('a repeated finding is compared by how many times it occurs', () => {
  const once = results({ findings: [finding('sh/no-eval', 'proj/a.sh', 3)] });
  const twice = results({
    findings: [finding('sh/no-eval', 'proj/a.sh', 3), finding('sh/no-eval', 'proj/a.sh', 3)],
  });
  assert.equal(compareResults(once, twice).groups[0].added.length, 1);
  assert.equal(compareResults(twice, once).groups[0].removed.length, 1);
});

test('a new crash differs, and its stack trace does not make it a different crash', () => {
  const crash = (stack) => ({
    run: 'recommended',
    path: 'proj/a.sh',
    message: `TypeError: boom\n    at ${stack}`,
  });
  const before = results({ crashes: [crash('/home/ci/x.js:1:1')] });
  const same = results({ crashes: [crash('/Users/dev/y.js:9:9')] });
  assert.equal(compareResults(before, same).equal, true);

  const comparison = compareResults(results(), before);
  assert.equal(comparison.equal, false);
  assert.equal(
    formatReport(comparison),
    '[recommended] crashes: +1 -0\n  + proj/a.sh TypeError: boom\n',
  );
});

test('a file that stops parsing, or starts to, is a parse-failure change', () => {
  const failure = {
    run: 'recommended',
    path: 'proj/a.sh',
    inScope: true,
    line: 4,
    message: 'unexpected token',
  };
  const comparison = compareResults(results(), results({ parseFailures: [failure] }));
  assert.equal(comparison.equal, false);
  assert.equal(
    formatReport(comparison),
    '[recommended] parse failures: +1 -0\n  + proj/a.sh:4 unexpected token\n',
  );
  assert.equal(
    formatReport(compareResults(results({ parseFailures: [failure] }), results())),
    '[recommended] parse failures: +0 -1\n  - proj/a.sh:4 unexpected token\n',
  );
});

test('a new fix-safety failure is reported under its rule', () => {
  const fixFailure = {
    run: 'recommended',
    path: 'proj/a.sh',
    ruleId: 'sh/quote-expansions',
    kind: 'fix',
    line: 2,
    column: 3,
  };
  const comparison = compareResults(results(), results({ fixFailures: [fixFailure] }));
  assert.equal(
    formatReport(comparison),
    '[recommended] fix-safety failures for sh/quote-expansions: +1 -0\n  + proj/a.sh:2 fix\n',
  );
});

test('runs over different pinned corpora are reported as differing', () => {
  const moved = results({ projects: [{ name: 'proj', commit: 'def', files: 3 }] });
  const comparison = compareResults(results(), moved);
  assert.equal(comparison.equal, false);
  assert.deepEqual(comparison.corpus, [
    'project proj: commit abc → def',
    'project proj: 2 → 3 files',
  ]);
});
