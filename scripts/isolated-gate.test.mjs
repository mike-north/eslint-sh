/** Tests the isolation contract without running the contributor gate. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  assertIsolatedAncestors,
  keptMarker,
  normalizeEnvironment,
  parseArguments,
  pruneStaleWorkDirectories,
  staleAfterMs,
  warnIfDirty,
} from './isolated-gate.mjs';

// Like other fixture suites, these tests rely on the gate or contributor to provide a clean temp directory.
assertIsolatedAncestors(tmpdir());

test('rejects every resolution marker in an ancestor and accepts a clean tree', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gate-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const parent = join(root, 'parent');
  const target = join(parent, 'child');
  mkdirSync(target, { recursive: true });
  assert.doesNotThrow(() => assertIsolatedAncestors(target));
  for (const marker of ['node_modules', 'package.json', 'tsconfig.json', 'pnpm-workspace.yaml']) {
    const path = join(parent, marker);
    if (marker === 'node_modules') mkdirSync(path);
    else writeFileSync(path, '');
    assert.throws(
      () => assertIsolatedAncestors(target),
      (error) => error.message.includes(path),
    );
    rmSync(path, { recursive: true });
  }
});

test('checks the filesystem root for a marker', () => {
  assert.throws(
    () => assertIsolatedAncestors('/child', (path) => path === '/package.json'),
    /\/package\.json/u,
  );
});

test('parses options and parent override with flag precedence', () => {
  assert.deepEqual(parseArguments([], { ISOLATED_GATE_PARENT: '/env' }), {
    parent: '/env',
    keep: false,
  });
  assert.deepEqual(
    parseArguments(['--parent', '/flag', '--keep'], { ISOLATED_GATE_PARENT: '/env' }),
    { parent: '/flag', keep: true },
  );
  assert.throws(() => parseArguments(['--parent']), /--parent/u);
  assert.throws(() => parseArguments(['--unknown']), /--unknown/u);
});

test('removes ambient color and Nx settings while preserving useful environment', () => {
  const env = normalizeEnvironment(
    {
      PATH: '/bin',
      HOME: '/home',
      npm_config_store_dir: '/store',
      HTTPS_PROXY: 'proxy',
      npm_lifecycle_event: 'test',
      npm_package_name: 'old',
      npm_package_json: '/old/package.json',
      npm_execpath: '/pnpm',
      INIT_CWD: '/old',
      PNPM_SCRIPT_SRC_DIR: '/old',
      TMPDIR: '/dirty',
      TMP: '/dirty',
      TEMP: '/dirty',
      FORCE_COLOR: '1',
      NO_COLOR: '1',
      NX_DAEMON: 'true',
      NX_SKIP_NX_CACHE: 'false',
      NX_CACHE_DIRECTORY: '/elsewhere',
      NX_WORKSPACE_DATA_DIRECTORY: '/elsewhere',
      NX_CLOUD_ACCESS_TOKEN: 'secret',
    },
    '/copy',
    '/work/tmp',
  );
  for (const name of [
    'FORCE_COLOR',
    'NO_COLOR',
    'NX_CLOUD_ACCESS_TOKEN',
    'npm_lifecycle_event',
    'npm_package_name',
    'npm_package_json',
    'INIT_CWD',
    'PNPM_SCRIPT_SRC_DIR',
  ])
    assert.equal(env[name], undefined);
  assert.ok(env.PATH.endsWith(':/bin'));
  assert.equal(env.HOME, '/home');
  assert.equal(env.npm_config_store_dir, '/store');
  assert.equal(env.HTTPS_PROXY, 'proxy');
  assert.equal(env.npm_execpath, '/pnpm');
  for (const name of ['TMPDIR', 'TMP', 'TEMP']) assert.equal(env[name], '/work/tmp');
  assert.equal(env.NX_DAEMON, 'false');
  assert.equal(env.NX_SKIP_NX_CACHE, 'true');
  assert.equal(env.NX_CACHE_DIRECTORY, '/copy/.nx/cache');
  assert.equal(env.NX_WORKSPACE_DATA_DIRECTORY, '/copy/.nx/workspace-data');
});

test('warns that uncommitted changes are excluded', () => {
  const warnings = [];
  warnIfDirty(' M file\n', (message) => warnings.push(message));
  assert.match(warnings[0], /uncommitted changes.*not included/iu);
  warnIfDirty('', (message) => warnings.push(message));
  assert.equal(warnings.length, 1);
});

// The stub observes the real child environment and fails before any expensive gate work.
test('keeps a failed work directory with --keep and gives children a clean temp directory', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gate-outcome-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const parent = join(root, 'clean');
  const contaminated = join(root, 'dirty');
  const bin = join(root, 'bin');
  const hooks = join(root, 'user-hooks');
  const hookReceipt = join(root, 'hook-ran');
  const globalConfig = join(root, 'gitconfig');
  mkdirSync(parent);
  mkdirSync(contaminated);
  mkdirSync(bin);
  mkdirSync(hooks);
  writeFileSync(
    join(hooks, 'post-checkout'),
    `#!/bin/sh\nprintf ran > '${hookReceipt}'\nexit 1\n`,
    { mode: 0o755 },
  );
  writeFileSync(globalConfig, `[core]\n\thooksPath = ${hooks}\n`);
  writeFileSync(join(root, 'dirty', 'package.json'), '{}');
  const receipt = join(root, 'temp-receipt');
  writeFileSync(
    join(bin, 'pnpm'),
    `#!${process.execPath}\nrequire('node:fs').writeFileSync(${JSON.stringify(receipt)}, require('node:os').tmpdir());\nprocess.exit(1);\n`,
    { mode: 0o755 },
  );
  const script = fileURLToPath(new URL('./isolated-gate.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script, '--parent', parent, '--keep'], {
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: globalConfig,
      TMPDIR: contaminated,
      TMP: contaminated,
      TEMP: contaminated,
      PATH: [bin, dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter),
    },
    encoding: 'utf8',
  });
  assert.notEqual(result.status, 0, result.stderr);
  assert.match(result.stderr, /pnpm install --frozen-lockfile/u);
  assert.equal(existsSync(hookReceipt), false, 'copy checkout must not run user hooks');
  const entries = readdirSync(parent);
  assert.equal(entries.length, 1);
  const work = join(parent, entries[0]);
  assert.ok(existsSync(join(work, 'repo', '.git')));
  assert.ok(existsSync(join(work, keptMarker)), 'a kept directory is marked so pruning skips it');
  const childTemp = readFileSync(receipt, 'utf8');
  assert.equal(childTemp, realpathSync(join(work, 'tmp')));
  assert.doesNotThrow(() => assertIsolatedAncestors(childTemp));
});

test('removes a failed work directory without --keep', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gate-cleanup-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const parent = join(root, 'clean');
  const bin = join(root, 'bin');
  mkdirSync(parent);
  mkdirSync(bin);
  writeFileSync(join(bin, 'pnpm'), `#!${process.execPath}\nprocess.exit(1);\n`, { mode: 0o755 });
  const script = fileURLToPath(new URL('./isolated-gate.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script, '--parent', parent], {
    env: {
      ...process.env,
      PATH: [bin, dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter),
    },
    encoding: 'utf8',
  });
  assert.notEqual(result.status, 0, result.stderr);
  assert.match(result.stderr, /pnpm install --frozen-lockfile/u);
  assert.match(result.stdout, /Removed isolated work directory.*--keep/u);
  assert.deepEqual(readdirSync(parent), []);
});

test('prunes only stale, unkept gate work directories', (t) => {
  const parent = mkdtempSync(join(tmpdir(), 'gate-prune-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const now = Date.now();
  const make = (name, ageMs, kept = false) => {
    const path = join(parent, name);
    mkdirSync(join(path, 'repo'), { recursive: true });
    if (kept) writeFileSync(join(path, keptMarker), '');
    const time = (now - ageMs) / 1000;
    utimesSync(path, time, time);
    return path;
  };
  const stale = make('eslint-sh-gate-stale', staleAfterMs + 1000);
  make('eslint-sh-gate-fresh', 1000);
  make('eslint-sh-gate-kept', staleAfterMs + 1000, true);
  make('unrelated-dir', staleAfterMs + 1000);
  writeFileSync(join(parent, 'eslint-sh-gate-file'), '');
  const logs = [];
  assert.deepEqual(
    pruneStaleWorkDirectories(parent, now, (message) => logs.push(message)),
    [stale],
  );
  assert.deepEqual(readdirSync(parent).sort(), [
    'eslint-sh-gate-file',
    'eslint-sh-gate-fresh',
    'eslint-sh-gate-kept',
    'unrelated-dir',
  ]);
  assert.match(logs[0], /Pruned 1 stale/u);
  assert.deepEqual(pruneStaleWorkDirectories(join(parent, 'missing'), now), []);
});

test('explains an invalid copy parent', () => {
  const script = fileURLToPath(new URL('./isolated-gate.mjs', import.meta.url));
  const result = spawnSync(
    process.execPath,
    [script, '--parent', join(tmpdir(), 'missing-gate-parent', 'nope')],
    { encoding: 'utf8' },
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /copy parent.*existing directory.*--parent/iu);
});

test('a blocked default parent names the marker and suggests a clean parent', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gate-blocked-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const marker = join(root, 'package.json');
  const temp = join(root, 'temp');
  mkdirSync(temp);
  writeFileSync(marker, '{}');
  const env = { ...process.env, TMPDIR: temp, TMP: temp, TEMP: temp };
  delete env.ISOLATED_GATE_PARENT;
  const script = fileURLToPath(new URL('./isolated-gate.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script], { env, encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.ok(result.stderr.includes(realpathSync(marker)));
  assert.match(result.stderr, /--parent/u);
});
