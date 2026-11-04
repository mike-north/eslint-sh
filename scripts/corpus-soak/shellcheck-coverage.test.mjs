/**
 * Tests for the shellcheck coverage measurement's comparison logic, on
 * hand-written findings. The measurement itself needs the corpus and a
 * shellcheck binary, so it is not part of CI; these inputs pin how it counts.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  coverageByCode,
  coverageByRule,
  indexEslintFindings,
  rulesBeside,
  sampleCode,
} from './shellcheck-coverage.mjs';

const eslint = (ruleId, path, line, endLine = line, run = 'recommended', column = 1) => ({
  run,
  ruleId,
  path,
  line,
  endLine,
  column,
});
const sc = (code, path, line, endLine = line, column = 1, fix = false) => ({
  code,
  path,
  line,
  endLine,
  column,
  level: 'warning',
  message: `SC${code}`,
  fix,
});

test('pools runs: the same finding from two presets counts once, parse errors are dropped', () => {
  const byPath = indexEslintFindings([
    eslint('sh/no-eval', 'p/a.sh', 3, 3, 'recommended'),
    eslint('sh/no-eval', 'p/a.sh', 3, 3, 'agent-authored'),
    { ruleId: null, path: 'p/a.sh', line: 1 },
  ]);
  assert.equal(byPath.get('p/a.sh').length, 1);
});

test('a rule is beside a code when their line ranges intersect, and not otherwise', () => {
  const byPath = indexEslintFindings([
    eslint('sh/quote-expansions', 'p/a.sh', 5),
    eslint('sh/no-eval', 'p/a.sh', 7, 9),
    eslint('sh/no-eval', 'p/b.sh', 5),
  ]);
  assert.deepEqual(rulesBeside(sc(2086, 'p/a.sh', 5), byPath), ['sh/quote-expansions']);
  assert.deepEqual(rulesBeside(sc(2086, 'p/a.sh', 8), byPath), ['sh/no-eval']);
  assert.deepEqual(rulesBeside(sc(2086, 'p/a.sh', 4, 7), byPath).sort(), [
    'sh/no-eval',
    'sh/quote-expansions',
  ]);
  assert.deepEqual(rulesBeside(sc(2086, 'p/a.sh', 6), byPath), []);
});

test('per code: findings, files, projects, shellcheck fixes and rules beside', () => {
  const byPath = indexEslintFindings([eslint('sh/quote-expansions', 'p/a.sh', 1)]);
  const [e, f] = coverageByCode(
    [
      sc(2086, 'p/a.sh', 1, 1, 1, true),
      sc(2086, 'p/a.sh', 2),
      sc(2086, 'q/b.sh', 1),
      sc(2164, 'q/b.sh', 9),
    ],
    byPath,
  );
  assert.equal(e.code, 'SC2086');
  assert.equal(e.findings, 3);
  assert.equal(e.files, 2);
  assert.equal(e.projectCount, 2);
  assert.deepEqual(e.projects, { p: 2, q: 1 });
  assert.equal(e.withShellcheckFix, 1);
  assert.equal(e.besideAny, 1);
  assert.deepEqual(e.besideRule, { 'sh/quote-expansions': 1 });
  assert.equal(f.code, 'SC2164');
  assert.equal(f.besideAny, 0);
});

test('per rule: the reverse view counts each rule finding once per code', () => {
  const byPath = indexEslintFindings([
    eslint('sh/no-unchecked-cd', 'p/a.sh', 4),
    eslint('sh/no-unchecked-cd', 'p/a.sh', 8),
  ]);
  const [e] = coverageByRule([sc(2164, 'p/a.sh', 4), sc(2164, 'p/a.sh', 4, 4, 9)], byPath);
  assert.equal(e.findings, 2);
  assert.equal(e.besideAny, 1);
  assert.deepEqual(e.besideCode, { SC2164: 1 });
});

test('samples are stable and spread across projects', () => {
  const many = Array.from({ length: 20 }, (_, i) => sc(2086, `big/f${i}.sh`, i + 1));
  const sample = sampleCode([...many, sc(2086, 'small/x.sh', 1)], 4);
  assert.equal(sample.length, 4);
  assert.ok(sample.some((c) => c.path.startsWith('small/')));
  assert.deepEqual(sampleCode([...many, sc(2086, 'small/x.sh', 1)].reverse(), 4), sample);
});
