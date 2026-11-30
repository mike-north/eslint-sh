/**
 * Runs the full contributor gate on a clean copy of committed HEAD, with its own temp
 * directory and a normalized environment. Project markers above fixture temp directories
 * and ambient Nx or color settings can change resolution and output. Invoke with
 * `pnpm run check:isolated-gate [--parent DIRECTORY] [--keep]`. The work directory is removed
 * when the run ends, pass or fail, unless `--keep` is given. At startup, work directories this
 * script created whose run has ended without cleaning up are pruned from the parent.
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  accessSync,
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
import { hostname, tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import semver from 'semver';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const markers = ['node_modules', 'package.json', 'tsconfig.json', 'pnpm-workspace.yaml'];
const workPrefix = 'eslint-sh-gate-';
/** Written into every work directory at creation: the only proof that pruning may remove it. */
export const ownerMarker = '.gate-owner.json';
/** Written at creation when `--keep` is given, so a kept copy survives even a killed run. */
export const keptMarker = '.kept';

/** Whether a process exists; EPERM means it exists under another user. */
export function processIsAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
}

/** Record which process on which host owns `work`. */
export function writeOwner(work, pid = process.pid, host = hostname()) {
  const owner = { pid, host, token: randomUUID() };
  writeFileSync(join(work, ownerMarker), JSON.stringify(owner), { flag: 'wx' });
  return owner;
}

/** Read a work directory's owner record, or null when it is missing, not a plain file, or malformed. */
export function readOwner(work) {
  const path = join(work, ownerMarker);
  try {
    if (!lstatSync(path).isFile()) return null;
    const owner = JSON.parse(readFileSync(path, 'utf8'));
    if (
      Number.isInteger(owner?.pid) &&
      owner.pid > 0 &&
      typeof owner.host === 'string' &&
      typeof owner.token === 'string'
    )
      return owner;
  } catch {
    // An unreadable record proves nothing; the directory is not ours to remove.
  }
  return null;
}

/** Remove a work directory, deleting its owner record last so a partial removal can be retried. */
export function removeWorkDirectory(work) {
  for (const name of readdirSync(work))
    if (name !== ownerMarker) rmSync(join(work, name), { recursive: true, force: true });
  rmSync(join(work, ownerMarker), { force: true });
  rmdirSync(work);
}

/**
 * Remove gate work directories in `parent` whose owning gate run has ended without cleaning
 * up (killed, or its cleanup failed). A directory is removed only when it carries this
 * script's owner record for this host, its owner process no longer exists, and it was not
 * kept with `--keep`. Directories without a record (older gate versions, or anything else
 * with a matching name) are reported and left alone.
 */
export function pruneStaleWorkDirectories(
  parent,
  { host = hostname(), isAlive = processIsAlive, log = console.log } = {},
) {
  let entries;
  try {
    entries = readdirSync(parent);
  } catch {
    return [];
  }
  const removed = [];
  let unowned = 0;
  for (const name of entries) {
    if (!name.startsWith(workPrefix)) continue;
    const path = join(parent, name);
    try {
      if (!lstatSync(path).isDirectory()) continue;
      if (existsSync(join(path, keptMarker))) continue;
      const owner = readOwner(path);
      if (!owner) {
        unowned++;
        continue;
      }
      if (owner.host !== host || isAlive(owner.pid)) continue;
      // Claim the directory by renaming it, then confirm the record moved with it, so a
      // directory swapped in after the checks above is never the one removed.
      const claimed = join(parent, `${workPrefix}prune-${randomUUID()}`);
      renameSync(path, claimed);
      const moved = readOwner(claimed);
      if (moved?.token !== owner.token || existsSync(join(claimed, keptMarker))) {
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
      `Left ${unowned} ${workPrefix}* director${unowned === 1 ? 'y' : 'ies'} in ${parent} without an owner record (kept copies or older gate versions); remove them by hand when no longer needed.`,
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

const signalExitCodes = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 };
/** How long an interrupted step may take to exit before it is killed. */
const killAfterMs = 10_000;
let current = null;
let interrupted = null;

/**
 * Stop the gate on SIGINT, SIGTERM or SIGHUP: forward the signal to the running step, kill it
 * if it does not exit, and start no further step, so cleanup runs and the gate fails.
 */
function handleTerminationSignals() {
  for (const signal of Object.keys(signalExitCodes))
    process.on(signal, () => {
      interrupted ??= signal;
      process.exitCode = signalExitCodes[signal];
      if (!current) return;
      const child = current;
      child.kill(signal);
      setTimeout(() => child.exitCode === null && child.kill('SIGKILL'), killAfterMs).unref();
    });
}

/** Run one step at a time so the first failing gate step is authoritative. */
function run(command, args, options) {
  if (interrupted) return Promise.reject(new Error(`Interrupted by ${interrupted}`));
  const capture = options.stdio !== 'inherit';
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, {
      ...options,
      stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    });
    current = child;
    let stdout = '';
    if (capture) child.stdout.on('data', (chunk) => (stdout += chunk));
    const fail = (detail) => reject(new Error(`${command} ${args.join(' ')} failed${detail}`));
    child.on('error', (error) => {
      current = null;
      fail(`: ${error.message}`);
    });
    child.on('close', (status, signal) => {
      current = null;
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
  writeOwner(work);
  if (keep) writeFileSync(join(work, keptMarker), '');
  const copy = join(work, 'repo');
  const temp = join(work, 'tmp');
  const hooks = join(work, 'empty-hooks');
  console.log(`Isolated work directory: ${work}`);
  let success = false;
  try {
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
      {
        env,
        stdio: 'inherit',
      },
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
      // A cleanup failure is reported but never replaces the gate's own result.
      try {
        removeWorkDirectory(work);
        console.log(
          `Removed isolated work directory: ${work}${success ? '' : ' (rerun with --keep to inspect a failure)'}`,
        );
      } catch (error) {
        console.error(
          `Could not remove isolated work directory ${work}: ${error.message}. A later run prunes it once this process has exited.`,
        );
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
