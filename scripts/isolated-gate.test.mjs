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
  chmodSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  assertIsolatedAncestors,
  normalizeEnvironment,
  parseArguments,
  newOwner,
  ownerMarker,
  pruneStaleWorkDirectories,
  staleAfterMs,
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
    timeout: 30_000,
    env: {
      ...process.env,
      PATH: [bin, dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter),
    },
    encoding: 'utf8',
  });
}

/** Poll until `condition` holds, failing after `timeoutMs`. */
async function waitFor(condition, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('timed out waiting for a condition');
    await new Promise((done) => setTimeout(done, 50));
  }
}

/**
 * Whether a process (or, for a negative id, a process group) exists. A Linux zombie counts as
 * exited, since a container's init may not reap orphans promptly.
 */
function alive(pid) {
  try {
    process.kill(pid, 0);
  } catch (error) {
    return error.code !== 'ESRCH';
  }
  if (pid > 0 && process.platform === 'linux') {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
      return stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) !== 'Z';
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * Start the gate with a pnpm step that spawns a sleeping worker, and wait until the worker
 * runs. Teardown is registered first, so a failed start never leaves processes behind.
 */
async function startGateWithSleepingStep(t, root, parent, { ignoreTerm = false } = {}) {
  const bin = join(root, 'sleeping-bin');
  const workerFile = join(root, 'worker-pid');
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    join(bin, 'pnpm'),
    `#!${process.execPath}
const { spawn } = require('node:child_process');
${ignoreTerm ? "process.on('SIGTERM', () => {});" : ''}
const worker = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60_000)'], { stdio: 'ignore' });
require('node:fs').writeFileSync(${JSON.stringify(workerFile)}, process.pid + ' ' + worker.pid);
setTimeout(() => {}, 60_000);
`,
    { mode: 0o755 },
  );
  const child = spawn(process.execPath, [gateScript, '--parent', parent], {
    env: {
      ...process.env,
      PATH: [bin, dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const gate = { child, stepPid: 0, workerPid: 0, output: '' };
  t.after(() => {
    child.kill('SIGKILL');
    if (gate.stepPid && alive(-gate.stepPid)) process.kill(-gate.stepPid, 'SIGKILL');
  });
  child.stdout.on('data', (chunk) => (gate.output += chunk));
  child.stderr.on('data', (chunk) => (gate.output += chunk));
  await waitFor(() => {
    if (child.exitCode !== null) throw new Error(`gate exited early: ${gate.output}`);
    return existsSync(workerFile) && readFileSync(workerFile, 'utf8') !== '';
  });
  [gate.stepPid, gate.workerPid] = readFileSync(workerFile, 'utf8').split(' ').map(Number);
  return gate;
}

/** Wait for a child to exit, failing after `timeoutMs`. */
async function exitOf(child, timeoutMs = 20_000) {
  if (child.exitCode !== null || child.signalCode !== null) return child.exitCode;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('timed out waiting for the gate to exit'));
    }, timeoutMs);
  });
  try {
    const [status] = await Promise.race([once(child, 'exit'), timeout]);
    return status;
  } finally {
    clearTimeout(timer);
  }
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
  assert.equal(env.NX_ISOLATE_PLUGINS, 'false');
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
    timeout: 30_000,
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
  assert.equal(readOwner(work)?.kept, true, 'a kept directory is marked so pruning skips it');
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

test('prunes only old, unkept work directories this script created', (t) => {
  const parent = mkdtempSync(join(tmpdir(), 'gate-prune-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const now = Date.now();
  const old = now - staleAfterMs - 1000;
  const oldSeconds = old / 1000;
  const make = (name, { createdAt = old, keep = false, owner = true, recordPath } = {}) => {
    const path = join(parent, name);
    mkdirSync(join(path, 'repo', 'deep'), { recursive: true });
    writeFileSync(join(path, 'repo', 'deep', 'file'), '');
    if (owner) writeOwner(path, newOwner(recordPath ?? path, { keep, now: createdAt }));
    return path;
  };
  const pending = (name, content, { modified } = {}) => {
    const path = join(parent, name);
    mkdirSync(path);
    writeFileSync(join(path, `${ownerMarker}.tmp`), content);
    if (modified) utimesSync(join(path, `${ownerMarker}.tmp`), modified, modified);
    return path;
  };
  const at = (name) => join(parent, name);
  const stale = make('eslint-sh-gate-Stale1');
  make('eslint-sh-gate-Fresh1', { createdAt: now - 1000 });
  make('eslint-sh-gate-Kept01', { keep: true });
  make('eslint-sh-gate-Legacy', { owner: false });
  make('eslint-sh-gate-Stale1-backup');
  make('unrelated-dir');
  mkdirSync(join(parent, 'eslint-sh-gate-Forged'));
  writeFileSync(join(parent, 'eslint-sh-gate-Forged', ownerMarker), 'not json');
  const pendingStale = pending(
    'eslint-sh-gate-Pend01',
    JSON.stringify(newOwner(at('eslint-sh-gate-Pend01'), { now: old })),
  );
  pending(
    'eslint-sh-gate-Pend02',
    JSON.stringify(newOwner(at('eslint-sh-gate-Pend02'), { keep: true, now: old })),
  );
  pending('eslint-sh-gate-Pend03', 'arbitrary text');
  pending('eslint-sh-gate-Pend04', JSON.stringify(newOwner(at('eslint-sh-gate-Pend04'))));
  const pendingEmpty = pending('eslint-sh-gate-Pend05', '', { modified: oldSeconds });
  make('eslint-sh-gate-Copy01', { recordPath: '/elsewhere/eslint-sh-gate-Copy01' });
  const emptyOld = join(parent, 'eslint-sh-gate-Empty1');
  mkdirSync(emptyOld);
  utimesSync(emptyOld, oldSeconds, oldSeconds);
  mkdirSync(join(parent, 'eslint-sh-gate-Empty2'));
  writeFileSync(join(parent, 'eslint-sh-gate-File01'), '');
  symlinkSync(stale, join(parent, 'eslint-sh-gate-Link01'));
  const logs = [];
  const removed = pruneStaleWorkDirectories(parent, { now, log: (message) => logs.push(message) });
  assert.deepEqual(removed.sort(), [emptyOld, pendingEmpty, pendingStale, stale].sort());
  assert.deepEqual(readdirSync(parent).sort(), [
    'eslint-sh-gate-Copy01',
    'eslint-sh-gate-Empty2',
    'eslint-sh-gate-File01',
    'eslint-sh-gate-Forged',
    'eslint-sh-gate-Fresh1',
    'eslint-sh-gate-Kept01',
    'eslint-sh-gate-Legacy',
    'eslint-sh-gate-Link01',
    'eslint-sh-gate-Pend02',
    'eslint-sh-gate-Pend03',
    'eslint-sh-gate-Pend04',
    'eslint-sh-gate-Stale1-backup',
    'unrelated-dir',
  ]);
  assert.match(logs.join('\n'), /Pruned 4 stale/u);
  assert.match(logs.join('\n'), /Left 3 .*without an owner record/u);
  assert.deepEqual(pruneStaleWorkDirectories(join(parent, 'missing')), []);
});

test('removes a tree whose directories a step made read-only', (t) => {
  if (process.platform === 'win32' || process.getuid?.() === 0)
    return t.skip('permissions do not restrict this user');
  const work = mkdtempSync(join(tmpdir(), 'gate-remove-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  writeOwner(work, newOwner(work));
  mkdirSync(join(work, 'repo', 'locked'), { recursive: true });
  writeFileSync(join(work, 'repo', 'locked', 'file'), '');
  chmodSync(join(work, 'repo', 'locked'), 0o555);
  removeWorkDirectory(work);
  assert.equal(existsSync(work), false);
});

test('a live run keeps its directory, even after its gate is killed, while another run prunes', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gate-concurrent-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const parent = join(root, 'clean');
  mkdirSync(parent);
  const gate = await startGateWithSleepingStep(t, root, parent);
  const [work] = readdirSync(parent);
  assert.equal(runGateWithFailingPnpm(root, parent).status, 1);
  assert.deepEqual(readdirSync(parent), [work]);
  gate.child.kill('SIGKILL');
  await exitOf(gate.child);
  assert.equal(alive(gate.workerPid), true, 'the step outlives its gate');
  assert.equal(runGateWithFailingPnpm(root, parent).status, 1);
  assert.deepEqual(readdirSync(parent), [work]);
});

test('a SIGTERM to the gate alone stops the whole step and removes the work directory', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gate-signal-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const parent = join(root, 'clean');
  mkdirSync(parent);
  const gate = await startGateWithSleepingStep(t, root, parent);
  gate.child.kill('SIGTERM');
  assert.equal(await exitOf(gate.child), 143, gate.output);
  assert.match(gate.output, /interrupted by SIGTERM/u);
  await waitFor(() => !alive(gate.workerPid));
  assert.deepEqual(readdirSync(parent), []);
});

test('a SIGQUIT to the gate also stops the step and removes the work directory', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gate-quit-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const parent = join(root, 'clean');
  mkdirSync(parent);
  const gate = await startGateWithSleepingStep(t, root, parent);
  gate.child.kill('SIGQUIT');
  assert.equal(await exitOf(gate.child), 131, gate.output);
  assert.deepEqual(readdirSync(parent), []);
});

test('kills a step that ignores the forwarded signal', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gate-escalate-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const parent = join(root, 'clean');
  mkdirSync(parent);
  const gate = await startGateWithSleepingStep(t, root, parent, { ignoreTerm: true });
  gate.child.kill('SIGTERM');
  assert.equal(await exitOf(gate.child, 30_000), 143, gate.output);
  assert.equal(alive(-gate.stepPid), false);
  assert.deepEqual(readdirSync(parent), []);
});

test('explains an invalid copy parent', () => {
  const script = fileURLToPath(new URL('./isolated-gate.mjs', import.meta.url));
  const result = spawnSync(
    process.execPath,
    [script, '--parent', join(tmpdir(), 'missing-gate-parent', 'nope')],
    { encoding: 'utf8', timeout: 30_000 },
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
  const result = spawnSync(process.execPath, [script], {
    env,
    encoding: 'utf8',
    timeout: 30_000,
  });
  assert.notEqual(result.status, 0);
  assert.ok(result.stderr.includes(realpathSync(marker)));
  assert.match(result.stderr, /--parent/u);
});
