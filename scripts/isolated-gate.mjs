/**
 * Runs the full contributor gate on a clean copy of committed HEAD, with its own temp
 * directory and a normalized environment. Project markers above fixture temp directories
 * and ambient Nx or color settings can change resolution and output. Invoke with
 * `pnpm run check:isolated-gate [--parent DIRECTORY] [--keep]`. The work directory is removed
 * when the run ends, pass or fail, unless `--keep` is given. At startup, work directories this
 * script created whose run has ended without cleaning up are pruned from the parent.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  accessSync,
  chmodSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  lstatSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import semver from 'semver';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const markers = ['node_modules', 'package.json', 'tsconfig.json', 'pnpm-workspace.yaml'];
const workPrefix = 'eslint-sh-gate-';
/**
 * Written into every work directory as the run's first act: the only proof that pruning may
 * remove the directory. It records when the run started and whether `--keep` asked to retain
 * the copy.
 */
export const ownerMarker = '.gate-owner.json';
const pendingOwnerMarker = `${ownerMarker}.tmp`;
/**
 * A run cleans up its own copy whenever it exits short of a hard kill. Pruning only removes
 * copies older than this, far longer than any gate run takes, so it never needs to decide
 * whether a run is still alive.
 */
export const staleAfterMs = 7 * 24 * 60 * 60 * 1000;
const useProcessGroups = process.platform !== 'win32';

/** A new owner record for a run starting now. */
export function newOwner(work, { keep = false, now = Date.now() } = {}) {
  return { path: work, createdAt: now, kept: keep };
}

/** Write a work directory's owner record atomically, so readers never see a partial one. */
export function writeOwner(work, owner) {
  const pending = join(work, pendingOwnerMarker);
  writeFileSync(pending, JSON.stringify(owner), { mode: 0o600 });
  renameSync(pending, join(work, ownerMarker));
  return owner;
}

/** Parse an owner record file, or null when it is missing, not a plain file, or malformed. */
function parseOwnerFile(path) {
  try {
    if (!lstatSync(path).isFile()) return null;
    const owner = JSON.parse(readFileSync(path, 'utf8'));
    if (
      typeof owner?.path === 'string' &&
      Number.isFinite(owner.createdAt) &&
      typeof owner.kept === 'boolean'
    )
      return owner;
  } catch {
    // An unreadable record proves nothing; the directory is not ours to remove.
  }
  return null;
}

/** Read a work directory's owner record, or null when it has none. */
export function readOwner(work) {
  return parseOwnerFile(join(work, ownerMarker));
}

/** A name `mkdtemp` gives a work directory: the prefix and exactly six generated characters. */
const workName = /^eslint-sh-gate-[A-Za-z0-9]{6}$/u;

/** A fresh name in the work directory shape, used to claim a directory before removing it. */
function claimName() {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return workPrefix + Array.from(randomBytes(6), (byte) => alphabet[byte % 62]).join('');
}

/**
 * Decide whether the directory at `path`, created by the gate as `origin`, was left by a run
 * that started more than `staleAfterMs` before `now`. Returns 'stale', 'recent', or 'unowned'
 * (not provably created there by this script). A record names the path it was created at, so
 * a copy of a work directory saved elsewhere is not mistaken for the original.
 */
function classifyWorkDirectory(path, now, origin = path) {
  const stat = lstatSync(path);
  if (!stat.isDirectory()) return 'unowned';
  const entries = readdirSync(path);
  const age = (time) => (now - time >= staleAfterMs ? 'stale' : 'recent');
  const owner = readOwner(path);
  const judge = (record) =>
    record.path !== origin ? 'unowned' : record.kept ? 'recent' : age(record.createdAt);
  if (owner) return judge(owner);
  // A run killed while writing its first record leaves only the pending record, possibly
  // incomplete or empty; it is honored when it parses, and aged by its own timestamp otherwise.
  if (entries.length === 1 && entries[0] === pendingOwnerMarker) {
    const pendingPath = join(path, pendingOwnerMarker);
    const pendingStat = lstatSync(pendingPath);
    if (!pendingStat.isFile()) return 'unowned';
    const pending = parseOwnerFile(pendingPath);
    if (!pending) return age(pendingStat.mtimeMs);
    return judge(pending);
  }
  // A run killed before its first record, or between deleting its record and its directory,
  // leaves an empty directory; `rmdir` cannot remove anything else.
  if (entries.length === 0) return now - stat.mtimeMs >= staleAfterMs ? 'stale' : 'recent';
  return 'unowned';
}

/** Give the owner write and search permission on every directory in a tree, without following links. */
function makeTreeWritable(path) {
  const stat = lstatSync(path);
  if (!stat.isDirectory()) return;
  chmodSync(path, stat.mode | 0o700);
  for (const name of readdirSync(path)) makeTreeWritable(join(path, name));
}

/** Remove one entry, restoring directory permissions a step may have dropped if the first try fails. */
function removeEntry(path) {
  try {
    rmSync(path, { recursive: true, force: true });
  } catch (error) {
    if (error.code !== 'EACCES' && error.code !== 'EPERM') throw error;
    makeTreeWritable(path);
    rmSync(path, { recursive: true, force: true });
  }
}

/** Remove a work directory, deleting its owner record last so a partial removal stays prunable. */
export function removeWorkDirectory(work) {
  chmodSync(work, lstatSync(work).mode | 0o700);
  for (const name of readdirSync(work)) if (name !== ownerMarker) removeEntry(join(work, name));
  rmSync(join(work, ownerMarker), { force: true });
  rmdirSync(work);
}

/**
 * Remove gate work directories in `parent` left by runs that were killed before they could
 * clean up. Only names in the exact `mkdtemp` shape are considered. Such a directory is removed
 * when its owner record (or, for a run killed while writing it, its pending record) names
 * this path, does not say `--keep`, and the run started more than `staleAfterMs` ago, or when
 * it is empty and was last changed that long ago (an empty directory holds no data). Other
 * directories are reported and left alone.
 *
 * The cutoff is a week, far longer than any gate run. A run that is suspended, stopped with
 * job control, or stuck on a hung step for longer than that can lose its disposable copy and
 * fail; a contributor's own work is never in that copy.
 *
 * Removal is best effort against a hostile parent: the directory is claimed by renaming it and
 * re-checking it, but a process that can rename entries in the parent (in a sticky temp
 * directory, only the same user) could still swap it after that check.
 */
export function pruneStaleWorkDirectories(parent, { now = Date.now(), log = console.log } = {}) {
  let entries;
  try {
    entries = readdirSync(parent);
  } catch {
    return [];
  }
  const removed = [];
  let unowned = 0;
  for (const name of entries) {
    if (!workName.test(name)) continue;
    const path = join(parent, name);
    try {
      const kind = classifyWorkDirectory(path, now);
      if (kind === 'unowned' && lstatSync(path).isDirectory()) unowned++;
      if (kind !== 'stale') continue;
      const claimed = join(parent, claimName());
      renameSync(path, claimed);
      if (classifyWorkDirectory(claimed, now, path) !== 'stale') {
        renameSync(claimed, path);
        continue;
      }
      removeWorkDirectory(claimed);
      removed.push(path);
    } catch (error) {
      log(`Could not prune stale work directory ${path}: ${error.message}`);
    }
  }
  if (removed.length)
    log(
      `Pruned ${removed.length} stale isolated work director${removed.length === 1 ? 'y' : 'ies'}.`,
    );
  if (unowned)
    log(
      `Left ${unowned} ${workPrefix}* director${unowned === 1 ? 'y' : 'ies'} in ${parent} without an owner record (from older gate versions or not created by this script); remove them by hand when no longer needed.`,
    );
  return removed;
}

/** Reject inherited package and TypeScript context through every ancestor, including root. */
export function assertIsolatedAncestors(target, exists = existsSync) {
  let directory = resolve(target);
  while (true) {
    for (const marker of markers) {
      const path = join(directory, marker);
      if (exists(path))
        throw new Error(
          `Isolation blocked by ${path}; choose a clean parent with --parent DIRECTORY or ISOLATED_GATE_PARENT, or reset TMPDIR.`,
        );
    }
    const parent = dirname(directory);
    if (parent === directory) return;
    directory = parent;
  }
}

/** Resolve the optional copy parent and retention policy, rejecting ambiguous input. */
export function parseArguments(args, env = process.env) {
  let parent = env.ISOLATED_GATE_PARENT || tmpdir();
  let keep = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--keep') keep = true;
    else if (args[i] === '--parent' && args[i + 1] && !args[i + 1].startsWith('--'))
      parent = args[++i];
    else throw new Error(`Invalid argument: ${args[i]}`);
  }
  return { parent, keep };
}

/** Strip color, Nx and launching-script metadata; retain package-manager configuration and npm_execpath.
 * Fixture temp files must share the copy's clean ancestry, not the caller's temp directory.
 */
export function normalizeEnvironment(source, copy, temp) {
  const env = Object.fromEntries(
    Object.entries(source).filter(
      ([key]) =>
        key !== 'FORCE_COLOR' &&
        key !== 'NO_COLOR' &&
        !key.startsWith('NX_') &&
        !key.startsWith('npm_lifecycle_') &&
        !key.startsWith('npm_package_') &&
        key !== 'INIT_CWD' &&
        key !== 'PNPM_SCRIPT_SRC_DIR',
    ),
  );
  env.NX_DAEMON = 'false';
  // Isolated plugin workers run in their own process groups, beyond the reach of the signals
  // the gate forwards to a step, and can outlive the copy they write into.
  env.NX_ISOLATE_PLUGINS = 'false';
  env.NX_SKIP_NX_CACHE = 'true';
  env.NX_WORKSPACE_DATA_DIRECTORY = join(copy, '.nx', 'workspace-data');
  env.NX_CACHE_DIRECTORY = join(copy, '.nx', 'cache');
  env.TMPDIR = temp;
  env.TMP = temp;
  env.TEMP = temp;
  // Keep PATH ordering when it already selects this Node, including a caller-selected pnpm.
  const nodeName = process.platform === 'win32' ? 'node.exe' : 'node';
  const firstNode = (env.PATH || '')
    .split(delimiter)
    .map((dir) => resolve(dir || '.', nodeName))
    .find((path) => {
      try {
        accessSync(path, constants.X_OK);
        return true;
      } catch {
        return false;
      }
    });
  if (!firstNode || realpathSync(firstNode) !== realpathSync(process.execPath))
    env.PATH = `${dirname(process.execPath)}${delimiter}${env.PATH || ''}`;
  return env;
}

/** Make the committed-tree boundary visible without preventing a useful run. */
export function warnIfDirty(status, warn = console.warn) {
  if (status.trim()) warn('Warning: uncommitted changes are not included in the isolated copy.');
}

const signalExitCodes = { SIGHUP: 129, SIGINT: 130, SIGQUIT: 131, SIGTERM: 143 };
/** How long an interrupted step may take to exit before it is killed. */
const killAfterMs = 10_000;
let current = null;
let interrupted = null;

/** Whether any process in a step's process group exists. EPERM means one exists under another user. */
function groupIsAlive(pid) {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
}

/** Signal a step and every process it started; each step leads its own process group. */
function signalStep(pid, signal) {
  try {
    process.kill(useProcessGroups ? -pid : pid, signal);
  } catch {
    // The step already exited.
  }
}

/** Block briefly; the gate is synchronous between steps and has nothing else to do. */
function pause(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Kill whatever a finished step left running in its group, so nothing writes into the copy afterwards. */
function stopLeftovers(pid) {
  if (!useProcessGroups || !groupIsAlive(pid)) return;
  console.error('Stopping processes the previous step left running.');
  signalStep(pid, 'SIGKILL');
  for (let waited = 0; waited < 5000 && groupIsAlive(pid); waited += 50) pause(50);
}

/**
 * Stop the gate on SIGINT, SIGQUIT, SIGTERM or SIGHUP: forward the signal to the running step's process
 * group, kill the group if the step does not exit, and start no further step, so cleanup runs
 * and the gate fails.
 */
function handleTerminationSignals() {
  for (const signal of Object.keys(signalExitCodes))
    process.on(signal, () => {
      interrupted ??= signal;
      process.exitCode = signalExitCodes[signal];
      if (!current) return;
      const { pid } = current;
      signalStep(pid, signal);
      setTimeout(() => signalStep(pid, 'SIGKILL'), killAfterMs).unref();
    });
}

/** Run one step at a time so the first failing gate step is authoritative. */
function run(command, args, options) {
  if (interrupted) return Promise.reject(new Error(`Interrupted by ${interrupted}`));
  const capture = options.stdio !== 'inherit';
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, {
      ...options,
      detached: useProcessGroups,
      stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    });
    const fail = (detail) => reject(new Error(`${command} ${args.join(' ')} failed${detail}`));
    if (child.pid === undefined) {
      child.on('error', (error) => fail(`: ${error.message}`));
      return;
    }
    current = child;
    let stdout = '';
    if (capture) child.stdout.on('data', (chunk) => (stdout += chunk));
    child.on('error', (error) => fail(`: ${error.message}`));
    child.on('close', (status, signal) => {
      current = null;
      stopLeftovers(child.pid);
      if (interrupted) fail(` (interrupted by ${interrupted})`);
      else if (status !== 0) fail(` (exit ${status ?? 'signal ' + signal})`);
      else resolvePromise(stdout.trim());
    });
  });
}

/** Clone the exact commit and remove the copy afterwards unless `--keep` retains it. */
async function main() {
  const { parent, keep } = parseArguments(process.argv.slice(2));
  const range = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).engines.node;
  if (!semver.satisfies(process.version, range))
    throw new Error(`Node ${process.version} does not satisfy engines.node ${range}`);
  let resolvedParent;
  try {
    resolvedParent = realpathSync(parent);
    if (!statSync(resolvedParent).isDirectory()) throw new Error('not a directory');
    accessSync(resolvedParent, constants.R_OK | constants.X_OK);
  } catch {
    throw new Error(
      `The copy parent must be an existing directory accessible to this process; choose one with --parent DIRECTORY or ISOLATED_GATE_PARENT: ${parent}`,
    );
  }
  assertIsolatedAncestors(resolvedParent);
  pruneStaleWorkDirectories(resolvedParent);
  handleTerminationSignals();
  const work = mkdtempSync(join(resolvedParent, workPrefix));
  const copy = join(work, 'repo');
  const temp = join(work, 'tmp');
  const hooks = join(work, 'empty-hooks');
  console.log(`Isolated work directory: ${work}`);
  let success = false;
  try {
    writeOwner(work, newOwner(work, { keep }));
    mkdirSync(temp);
    mkdirSync(hooks);
    const env = normalizeEnvironment(process.env, copy, temp);
    const gitOptions = { cwd: root, encoding: 'utf8', env };
    const head = await run('git', ['rev-parse', 'HEAD'], gitOptions);
    warnIfDirty(await run('git', ['status', '--porcelain'], gitOptions));
    // Copy construction must not execute a contributor's Git hooks; install may set up this repo's own hooks later.
    const noHooks = ['-c', `core.hooksPath=${hooks}`];
    await run(
      'git',
      [...noHooks, 'clone', '--quiet', '--no-hardlinks', '--no-checkout', root, copy],
      { env, stdio: 'inherit' },
    );
    await run('git', [...noHooks, 'checkout', '--quiet', '--detach', head], {
      cwd: copy,
      env,
      stdio: 'inherit',
    });
    for (const args of [
      ['install', '--frozen-lockfile'],
      ['run', 'build'],
      ['run', 'check'],
      ['test'],
    ]) {
      console.log(`Running pnpm ${args.join(' ')}`);
      await run('pnpm', args, { cwd: copy, env, stdio: 'inherit' });
    }
    success = true;
  } finally {
    if (keep) console.log(`Kept isolated work directory: ${work}`);
    else {
      // A cleanup failure fails the gate, but never replaces the error of a step that failed.
      try {
        removeWorkDirectory(work);
        console.log(
          `Removed isolated work directory: ${work}${success ? '' : ' (rerun with --keep to inspect a failure)'}`,
        );
      } catch (error) {
        console.error(
          `Could not remove isolated work directory ${work}: ${error.message}. A later run prunes it after a week.`,
        );
        process.exitCode ||= 1;
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode ||= 1;
  });
}
