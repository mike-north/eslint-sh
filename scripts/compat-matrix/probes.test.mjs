// Keeps the compat evidence complete without building any shell: every row of
// the gate table has at least one probe, every probe is well-formed, and the
// Evidence table in docs/compat.md has a row for every probe. Building and
// running the shells is scripts/compat-matrix/run.sh's job and needs a
// compiler and network, so it is not part of `pnpm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..');
const probesDir = join(here, 'probes');
const probeFiles = readdirSync(probesDir)
  .filter((name) => name.endsWith('.sh'))
  .sort();

/** The value of a probe's `# key: value` header line, or undefined. */
function header(source, key) {
  const match = new RegExp(`^# ${key}: *(.*)$`, 'm').exec(source);
  return match?.[1];
}

test('the gate table has exactly the features this test knows', () => {
  const source = readFileSync(
    join(repoRoot, 'packages/eslint-plugin/src/rules/compat/version-gates.ts'),
    'utf8',
  );
  const union = /export type CompatFeature =([^;]*);/.exec(source)?.[1] ?? '';
  const features = [...union.matchAll(/'([A-Za-z]+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(features, [
    'associativeArrays',
    'caseModification',
    'coproc',
    'declareGlobal',
    'doubleBracket',
    'lastpipe',
    'letCommand',
    'mapfile',
    'negativeArrayIndex',
    'sourceCommand',
  ]);
});

test('every gate row has a feature probe', () => {
  const covered = new Set(
    probeFiles.map((name) => header(readFileSync(join(probesDir, name), 'utf8'), 'feature')),
  );
  for (const feature of [
    'associativeArrays',
    'caseModification',
    'coproc',
    'declareGlobal',
    'doubleBracket',
    'lastpipe',
    'letCommand',
    'mapfile',
    'negativeArrayIndex',
    'sourceCommand',
  ]) {
    assert.ok(covered.has(feature), `no probe has "# feature: ${feature}"`);
  }
});

test('every compat rule with message advice has an advice probe', () => {
  const advised = new Set(
    probeFiles
      .map((name) => header(readFileSync(join(probesDir, name), 'utf8'), 'feature'))
      .filter((feature) => feature?.startsWith('compat/'))
      .map((feature) => feature.split(' ')[0]),
  );
  assert.deepEqual([...advised].sort(), [
    'compat/no-associative-arrays',
    'compat/no-case-modification',
    'compat/no-coproc',
    'compat/no-declare-g',
    'compat/no-double-bracket',
    'compat/no-lastpipe-semantics',
    'compat/no-let',
    'compat/no-mapfile',
    'compat/no-negative-array-index',
    'compat/no-source',
  ]);
});

test('every probe has feature, checks and expect headers', () => {
  for (const name of probeFiles) {
    const source = readFileSync(join(probesDir, name), 'utf8');
    for (const key of ['feature', 'checks', 'expect']) {
      assert.ok(header(source, key), `${name} has no "# ${key}:" header`);
    }
  }
});

test('the Evidence table in docs/compat.md has a row for every probe, and no others', () => {
  const doc = readFileSync(join(repoRoot, 'packages/eslint-plugin/docs/compat.md'), 'utf8');
  const start = doc.indexOf('## Evidence');
  assert.notEqual(start, -1, 'docs/compat.md has no "## Evidence" section');
  const evidence = doc.slice(start);
  const rows = [...evidence.matchAll(/^\| `([a-z0-9-]+)` +\|/gm)].map((m) => `${m[1]}.sh`).sort();
  assert.deepEqual(rows, probeFiles);
});
