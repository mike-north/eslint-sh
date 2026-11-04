/**
 * Tests for the soak compare mode's logic, on hand-written results. The soak
 * itself needs the network and minutes of CPU, so it is not part of CI; the
 * comparison it feeds is, and these inputs pin its behavior.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { compareResults, formatReport, runCompare, validateResults } from './compare.mjs';

/** A finding of `ruleId` in `path` at `line` under config `run`. */
const finding = (
  ruleId,
  path,
  line,
  run = 'recommended',
  message = `${ruleId} here`,
  extra = {},
) => ({
  run,
  path,
  inScope: true,
  dialect: 'bash',
  ruleId,
  line,
  column: 1,
  endLine: line,
  endColumn: 5,
  message,
  fix: false,
  suggestions: 0,
  ...extra,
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
    '[bash-3.2] findings for sh/no-eval: +1 -0\n  + proj/a.sh:3:1 sh/no-eval here [fix: no, suggestions: 0]\n',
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
    '[recommended] findings for sh/no-eval: +0 -1\n  - proj/a.sh:3:1 sh/no-eval here [fix: no, suggestions: 0]\n',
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

/** A parse failure in `proj/a.sh` with the given overrides. */
const parseFailure = (overrides = {}) => ({
  run: 'recommended',
  path: 'proj/a.sh',
  inScope: true,
  line: 4,
  message: 'unexpected token',
  ...overrides,
});

test('a parse failure that moves, changes message, changes scope or changes config differs', () => {
  const base = results({ parseFailures: [parseFailure()] });
  for (const change of [
    { line: 5 },
    { message: 'unterminated string' },
    { inScope: false },
    { run: 'bash-3.2' },
  ]) {
    const comparison = compareResults(base, results({ parseFailures: [parseFailure(change)] }));
    assert.equal(comparison.equal, false, JSON.stringify(change));
    assert.equal(
      comparison.groups.reduce((n, g) => n + g.added.length, 0),
      1,
    );
    assert.equal(
      comparison.groups.reduce((n, g) => n + g.removed.length, 0),
      1,
    );
  }
});

test('a finding that changes rule is removed under one rule and added under the other', () => {
  // The same place and message, so only the rule tells the two apart.
  const before = results({ findings: [finding('sh/no-eval', 'proj/a.sh', 3, 'recommended', 'm')] });
  const after = results({
    findings: [finding('sh/prefer-local', 'proj/a.sh', 3, 'recommended', 'm')],
  });
  assert.equal(
    formatReport(compareResults(before, after)),
    [
      '[recommended] findings for sh/no-eval: +0 -1',
      '  - proj/a.sh:3:1 m [fix: no, suggestions: 0]',
      '[recommended] findings for sh/prefer-local: +1 -0',
      '  + proj/a.sh:3:1 m [fix: no, suggestions: 0]',
      '',
    ].join('\n'),
  );
});

test('a finding that moves to another config is removed from one and added to the other', () => {
  const before = results({ findings: [finding('sh/no-eval', 'proj/a.sh', 3, 'recommended')] });
  const after = results({ findings: [finding('sh/no-eval', 'proj/a.sh', 3, 'bash-3.2')] });
  assert.equal(
    formatReport(compareResults(before, after)),
    [
      '[bash-3.2] findings for sh/no-eval: +1 -0',
      '  + proj/a.sh:3:1 sh/no-eval here [fix: no, suggestions: 0]',
      '[recommended] findings for sh/no-eval: +0 -1',
      '  - proj/a.sh:3:1 sh/no-eval here [fix: no, suggestions: 0]',
      '',
    ].join('\n'),
  );
});

test('a crash in another config, or in the CRLF copy, is a different crash', () => {
  const crash = (overrides) => ({
    run: 'recommended',
    path: 'proj/a.sh',
    message: 'boom',
    ...overrides,
  });
  const base = results({ crashes: [crash({})] });
  assert.equal(
    compareResults(base, results({ crashes: [crash({ run: 'bash-3.2' })] })).equal,
    false,
  );
  assert.equal(compareResults(base, results({ crashes: [crash({ crlf: true })] })).equal, false);
});

test('a fix-safety failure that changes rule or edit kind differs', () => {
  const failure = (overrides) => ({
    run: 'recommended',
    path: 'proj/a.sh',
    ruleId: 'sh/quote-expansions',
    kind: 'fix',
    line: 2,
    column: 3,
    ...overrides,
  });
  const base = results({ fixFailures: [failure({})] });
  for (const change of [
    { ruleId: 'sh/prefer-local' },
    { kind: 'suggestion' },
    { run: 'bash-3.2' },
  ]) {
    assert.equal(compareResults(base, results({ fixFailures: [failure(change)] })).equal, false);
  }
});

test('a new CRLF mismatch is reported with its location', () => {
  const mismatch = {
    run: 'recommended',
    path: 'proj/a.sh',
    kind: 'missing-finding',
    ruleId: 'sh/no-eval',
    line: 6,
    column: 2,
    message: 'sh/no-eval here',
  };
  const comparison = compareResults(results(), results({ crlfMismatches: [mismatch] }));
  assert.equal(comparison.equal, false);
  assert.equal(
    formatReport(comparison),
    '[recommended] CRLF mismatches: +1 -0\n  + proj/a.sh:6 sh/no-eval here\n',
  );
  assert.equal(compareResults(results({ crlfMismatches: [mismatch] }), results()).equal, false);
});

test('a result that is not shaped like results.json is rejected, not compared', () => {
  const bad = [
    [{}, /"projects" must be an array/],
    [null, /expected a JSON object/],
    [[], /expected a JSON object/],
    [{ findings: 'x', projects: 5 }, /"projects" must be an array/],
    [{ ...results(), findings: 'x' }, /"findings" .* must be an array/],
    [{ ...results(), crashes: undefined }, /"crashes" .* must be an array/],
    [{ ...results(), findings: [null] }, /"findings\[0\]" must be an object/],
    [{ ...results(), parseFailures: [{ run: 'r' }] }, /needs a string "path"/],
    [{ ...results(), findings: [{ run: 'r', path: 'p' }] }, /needs a string "ruleId"/],
    [{ ...results(), projects: [{ name: 'p' }] }, /"projects\[0\]"/],
  ];
  for (const [value, message] of bad) {
    assert.throws(() => validateResults(value, 'input'), message);
    assert.throws(() => compareResults(value, results()), message);
    assert.throws(() => compareResults(results(), value), message);
  }
});

test('the command exits 0 on a match, 1 on a difference and 2 on unusable input', () => {
  const dir = mkdtempSync(join(tmpdir(), 'soak-compare-'));
  const write = (name, text) => {
    const path = join(dir, name);
    writeFileSync(path, typeof text === 'string' ? text : JSON.stringify(text));
    return path;
  };
  const run = (...paths) => {
    const out = [];
    const err = [];
    const code = runCompare(paths, { write: (s) => out.push(s) }, { write: (s) => err.push(s) });
    return { code, out: out.join(''), err: err.join('') };
  };
  const same = write('same.json', results());
  const other = write('other.json', results({ findings: [finding('sh/no-eval', 'proj/a.sh', 3)] }));

  assert.deepEqual(run(same, same), { code: 0, out: 'the runs match\n', err: '' });
  assert.equal(run(same, other).code, 1);
  for (const unusable of [
    [write('empty.json', {}), same],
    [write('null.json', 'null'), same],
    [write('wrong.json', { findings: 'x', projects: 5 }), same],
    [write('invalid.json', 'not json'), same],
    [join(dir, 'missing.json'), same],
    [same],
  ]) {
    const { code, out, err } = run(...unusable);
    assert.equal(code, 2);
    assert.equal(out, '');
    assert.notEqual(err, '');
  }
});

test('a finding that loses its autofix, or gains one, is reported', () => {
  const at = (extra) =>
    results({
      findings: [finding('sh/quote-expansions', 'proj/a.sh', 3, 'recommended', 'm', extra)],
    });
  assert.equal(
    formatReport(compareResults(at({ fix: true }), at({ fix: false }))),
    [
      '[recommended] findings for sh/quote-expansions: +1 -1',
      '  + proj/a.sh:3:1 m [fix: no, suggestions: 0]',
      '  - proj/a.sh:3:1 m [fix: yes, suggestions: 0]',
      '',
    ].join('\n'),
  );
  assert.equal(compareResults(at({ fix: false }), at({ fix: true })).equal, false);
});

test('a finding whose suggestion count changes is reported', () => {
  const at = (suggestions) =>
    results({
      findings: [finding('sh/no-eval', 'proj/a.sh', 3, 'recommended', 'm', { suggestions })],
    });
  assert.equal(
    formatReport(compareResults(at(2), at(1))),
    [
      '[recommended] findings for sh/no-eval: +1 -1',
      '  + proj/a.sh:3:1 m [fix: no, suggestions: 1]',
      '  - proj/a.sh:3:1 m [fix: no, suggestions: 2]',
      '',
    ].join('\n'),
  );
});

test('CRLF mismatches that differ only in message are different mismatches', () => {
  const mismatch = (message) => ({
    run: 'recommended',
    path: 'proj/a.sh',
    kind: 'missing-finding',
    ruleId: 'sh/no-eval',
    line: 6,
    column: 2,
    message,
  });
  const comparison = compareResults(
    results({ crlfMismatches: [mismatch('first')] }),
    results({ crlfMismatches: [mismatch('second')] }),
  );
  assert.equal(comparison.equal, false);
  assert.equal(
    formatReport(comparison),
    '[recommended] CRLF mismatches: +1 -1\n  + proj/a.sh:6 second\n  - proj/a.sh:6 first\n',
  );
});

test('a finding without fix and suggestions fields is rejected', () => {
  const { fix, ...noFix } = finding('sh/no-eval', 'proj/a.sh', 3);
  const { suggestions, ...noSuggestions } = finding('sh/no-eval', 'proj/a.sh', 3);
  assert.equal(typeof fix + typeof suggestions, 'booleannumber');
  assert.throws(() => validateResults(results({ findings: [noFix] }), 'input'), /boolean "fix"/);
  assert.throws(
    () => validateResults(results({ findings: [noSuggestions] }), 'input'),
    /integer "suggestions"/,
  );
});

/** The shells a `--fix-checks` run records. */
const SHELLS = {
  bash: { path: '/usr/bin/bash', realPath: '/usr/bin/bash', sha256: 'aa', version: 'GNU bash 5.2' },
  sh: { path: '/usr/bin/sh', realPath: '/usr/bin/dash', sha256: 'bb', version: 'dash 0.5.12' },
};

/** A results value from a `--fix-checks` run, with the given overrides. */
const checked = (overrides = {}) =>
  results({
    shells: SHELLS,
    shellFailures: [],
    idempotenceFailures: [],
    conflictFailures: [],
    ...overrides,
  });

const shellFailure = (path, line = 3, extra = {}) => ({
  run: 'recommended',
  path,
  shell: 'bash',
  ruleId: 'sh/quote-expansions',
  kind: 'suggestion',
  line,
  column: 5,
  edit: { range: [0, 1], text: '"' },
  error: `/usr/bin/bash: line ${line}: syntax error near unexpected token \`)'\``,
  ...extra,
});

test('nine real-shell rejections do not compare equal to a clean run', () => {
  const dirty = checked({
    shellFailures: Array.from({ length: 9 }, (_, i) => shellFailure(`proj/f${i}.sh`)),
  });
  const comparison = compareResults(checked(), dirty);
  assert.equal(comparison.equal, false);
  const group = comparison.groups.find((g) => g.category === 'shellFailures');
  assert.equal(group.added.length, 9);
  assert.match(formatReport(comparison), /real-shell rejections for sh\/quote-expansions: \+9 -0/);
  assert.match(
    formatReport(comparison),
    /proj\/f0\.sh:3 bash rejects the suggestion: .*syntax error/,
  );
});

test('idempotence and conflict violations are compared, with their rules', () => {
  const before = checked();
  const after = checked({
    idempotenceFailures: [
      {
        run: 'agent-authored',
        path: 'proj/a.sh',
        kind: 'changed-on-second-pass',
        rules: ['sh/prefer-local'],
      },
      {
        run: 'agent-authored',
        path: 'proj/a.sh',
        kind: 'unsettled-fixable-finding',
        ruleId: 'sh/prefer-local',
        line: 4,
        column: 3,
      },
    ],
    conflictFailures: [
      {
        run: 'recommended',
        path: 'proj/b.sh',
        kind: 'duplicated-text',
        rules: ['sh/require-shebang', 'sh/require-strict-mode'],
        range: [0, 0],
      },
    ],
  });
  const report = formatReport(compareResults(before, after));
  assert.match(report, /idempotence violations: \+2 -0/);
  assert.match(report, /proj\/a\.sh:\? changed-on-second-pass \(sh\/prefer-local\)/);
  assert.match(report, /conflicting-fix violations: \+1 -0/);
  assert.match(report, /duplicated-text \(sh\/require-shebang, sh\/require-strict-mode\) at 0-0/);
});

test('a failure present in both runs is not a difference', () => {
  const failures = { shellFailures: [shellFailure('proj/a.sh')] };
  assert.equal(compareResults(checked(failures), checked(failures)).equal, true);
});

test('a run without the fix checks equals one that predates them', () => {
  const old = results();
  const unchecked = results({
    shells: null,
    shellFailures: [],
    idempotenceFailures: [],
    conflictFailures: [],
  });
  assert.equal(compareResults(old, unchecked).equal, true);
  assert.equal(compareResults(unchecked, old).equal, true);
});

test('a run with the checks that found nothing differs from one without, and says why', () => {
  const comparison = compareResults(results(), checked());
  assert.equal(comparison.equal, false);
  assert.match(
    formatReport(comparison),
    /fix checks differ:\n {2}fix checks \(--fix-checks\) ran only in the second run/,
  );
  const reverse = compareResults(checked(), results());
  assert.match(formatReport(reverse), /ran only in the first run/);
});

test('failures are not compared when only one run made the checks', () => {
  const dirty = checked({ shellFailures: [shellFailure('proj/a.sh')] });
  const comparison = compareResults(results(), dirty);
  assert.equal(comparison.groups.length, 0);
  assert.equal(comparison.checks.length, 1);
});

test('a different shell between two checked runs is reported', () => {
  const other = checked({
    shells: { ...SHELLS, sh: { ...SHELLS.sh, sha256: 'cc', version: 'dash 0.5.13' } },
  });
  const comparison = compareResults(checked(), other);
  assert.equal(comparison.equal, false);
  assert.match(
    comparison.checks[0],
    /^sh shell differs: \/usr\/bin\/dash dash 0\.5\.12 bb → \/usr\/bin\/dash dash 0\.5\.13 cc$/,
  );
});

test('a checked run whose failure lists are missing is rejected', () => {
  const broken = checked();
  delete broken.conflictFailures;
  assert.throws(() => validateResults(broken, 'broken'), /"conflictFailures".*must be an array/);
});
