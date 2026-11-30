/** Tests the isolation contract without running the contributor gate. */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  readdirSync,
  rmSync,
  symlinkSync,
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
  ownerMarker,
  pruneStaleWorkDirectories,
  readOwner,
  removeWorkDirectory,
  warnIfDirty,
  writeOwner,
} from './isolated-gate.mjs';

const gateScript = fileURLToPath(new URL('./isolated-gate.mjs', import.meta.url));

/** Run the gate with a pnpm stub that fails at once, before any expensive gate work. */
function runGateWithFailingPnpm(root, parent, extra = []) {
  const bin = join(root, 'failing-bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'pnpm'), `#!${process.execPath}\nprocess.exit(1);\n`, { mode: 0o755 });
  return spawnSync(process.execPath, [gateScript, '--parent', parent, ...extra], {
    env: {
      ...process.env,
      PATH: [bin, dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter),
    },
    encoding: 'utf8',
  });
}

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
  assert.equal(readOwner(work)?.pid > 0, true);
  const childTemp = readFileSync(receipt, 'utf8');
  assert.equal(childTemp, realpathSync(join(work, 'tmp')));
  assert.doesNotThrow(() => assertIsolatedAncestors(childTemp));
});

test('removes a failed work directory without --keep', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gate-cleanup-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const parent = join(root, 'clean');
  mkdirSync(parent);
  const result = runGateWithFailingPnpm(root, parent);
  assert.notEqual(result.status, 0, result.stderr);
  assert.match(result.stderr, /pnpm install --frozen-lockfile failed \(exit 1\)/u);
  assert.match(result.stdout, /Removed isolated work directory.*--keep/u);
  assert.deepEqual(readdirSync(parent), []);
});

test('prunes only owned gate directories whose run has ended', (t) => {
  const parent = mkdtempSync(join(tmpdir(), 'gate-prune-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const dead = 999_999;
  const make = (name, { pid, host = 'here', kept = false, owner = true } = {}) => {
    const path = join(parent, name);
    mkdirSync(join(path, 'repo', 'deep'), { recursive: true });
    writeFileSync(join(path, 'repo', 'deep', 'file'), '');
    if (owner) writeOwner(path, pid, host);
    if (kept) writeFileSync(join(path, keptMarker), '');
    return path;
  };
  const stale = make('eslint-sh-gate-dead', { pid: dead });
  make('eslint-sh-gate-live', { pid: process.pid });
  make('eslint-sh-gate-kept', { pid: dead, kept: true });
  make('eslint-sh-gate-other-host', { pid: dead, host: 'elsewhere' });
  make('eslint-sh-gate-legacy', { owner: false });
  make('unrelated-dir', { pid: dead });
  mkdirSync(join(parent, 'eslint-sh-gate-forged'));
  writeFileSync(join(parent, 'eslint-sh-gate-forged', ownerMarker), 'not json');
  writeFileSync(join(parent, 'eslint-sh-gate-file'), '');
  symlinkSync(stale, join(parent, 'eslint-sh-gate-link'));
  const logs = [];
  const removed = pruneStaleWorkDirectories(parent, {
    host: 'here',
    isAlive: (pid) => pid !== dead,
    log: (message) => logs.push(message),
  });
  assert.deepEqual(removed, [stale]);
  assert.deepEqual(readdirSync(parent).sort(), [
    'eslint-sh-gate-file',
    'eslint-sh-gate-forged',
    'eslint-sh-gate-kept',
    'eslint-sh-gate-legacy',
    'eslint-sh-gate-link',
    'eslint-sh-gate-live',
    'eslint-sh-gate-other-host',
    'unrelated-dir',
  ]);
  assert.match(logs.join('\n'), /Pruned 1 stale/u);
  assert.match(logs.join('\n'), /Left 2 .*without an owner record/u);
  assert.deepEqual(pruneStaleWorkDirectories(join(parent, 'missing')), []);
});

test('removes the owner record last so a partial removal stays prunable', (t) => {
  const work = mkdtempSync(join(tmpdir(), 'gate-remove-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const owner = writeOwner(work, 4242, 'here');
  assert.deepEqual(readOwner(work), owner);
  mkdirSync(join(work, 'repo'));
  removeWorkDirectory(work);
  assert.equal(existsSync(work), false);
});

test('a live run keeps its directory while a second run prunes', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gate-concurrent-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const parent = join(root, 'clean');
  mkdirSync(parent);
  const live = join(parent, 'eslint-sh-gate-live');
  mkdirSync(live);
  writeOwner(live);
  const legacyKept = join(parent, 'eslint-sh-gate-legacy');
  mkdirSync(join(legacyKept, 'repo'), { recursive: true });
  const result = runGateWithFailingPnpm(root, parent);
  assert.notEqual(result.status, 0, result.stderr);
  assert.deepEqual(readdirSync(parent).sort(), ['eslint-sh-gate-legacy', 'eslint-sh-gate-live']);
});

test('a SIGTERM to the gate alone stops the step and removes the work directory', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gate-signal-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const parent = join(root, 'clean');
  const bin = join(root, 'bin');
  const started = join(root, 'started');
  mkdirSync(parent);
  mkdirSync(bin);
  writeFileSync(
    join(bin, 'pnpm'),
    `#!${process.execPath}\nrequire('node:fs').writeFileSync(${JSON.stringify(started)}, '');\nsetTimeout(() => {}, 60_000);\n`,
    { mode: 0o755 },
  );
  const child = spawn(process.execPath, [gateScript, '--parent', parent], {
    env: {
      ...process.env,
      PATH: [bin, dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  while (!existsSync(started)) await new Promise((r) => setTimeout(r, 50));
  child.kill('SIGTERM');
  const [status] = await once(child, 'close');
  assert.equal(status, 143, output);
  assert.match(output, /interrupted by SIGTERM/u);
  assert.deepEqual(readdirSync(parent), []);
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
