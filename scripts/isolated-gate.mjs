/**
 * Runs the full contributor gate on a clean copy of committed HEAD, with its own temp
 * directory and a normalized environment. Project markers above fixture temp directories
 * and ambient Nx or color settings can change resolution and output. Invoke with
 * `pnpm run check:isolated-gate [--parent DIRECTORY] [--keep]`. The work directory is removed
 * when the run ends, pass or fail, unless `--keep` is given; stale unkept work directories from
 * interrupted runs are pruned from the parent at startup.
 */
import { spawnSync } from 'node:child_process';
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
/** Written into a work directory that `--keep` retained, so pruning leaves it for its owner. */
export const keptMarker = '.kept';
/** An unkept work directory this old belongs to no live run: a gate run takes well under a day. */
export const staleAfterMs = 24 * 60 * 60 * 1000;

/** Remove unkept gate work directories in `parent` left by runs that could not clean up. */
export function pruneStaleWorkDirectories(parent, now = Date.now(), log = console.log) {
  let entries;
  try {
    entries = readdirSync(parent);
  } catch {
    return [];
  }
  const removed = [];
  for (const name of entries) {
    if (!name.startsWith(workPrefix)) continue;
    const path = join(parent, name);
    try {
      const stat = lstatSync(path);
      if (!stat.isDirectory() || now - stat.mtimeMs < staleAfterMs) continue;
      if (existsSync(join(path, keptMarker))) continue;
      rmSync(path, { recursive: true, force: true });
      removed.push(path);
    } catch (error) {
      log(`Could not prune stale work directory ${path}: ${error.message}`);
    }
  }
  if (removed.length)
    log(
      `Pruned ${removed.length} stale isolated work director${removed.length === 1 ? 'y' : 'ies'}.`,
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

/** Run a command synchronously so the first failing gate step is authoritative. */
function run(command, args, options) {
  const result = spawnSync(command, args, options);
  if (result.error || result.status !== 0)
    throw new Error(
      `${command} ${args.join(' ')} failed${result.error ? `: ${result.error.message}` : ` (exit ${result.status ?? 'signal ' + result.signal})`}`,
    );
  return result.stdout?.toString().trim() ?? '';
}

/** Let an interrupted child return so cleanup runs; the run then fails like any other. */
function deferTerminationSignals() {
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
    process.on(signal, () => {
      process.exitCode = 1;
    });
}

/** Clone the exact commit and remove the copy afterwards unless `--keep` retains it. */
function main() {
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
  deferTerminationSignals();
  const work = mkdtempSync(join(resolvedParent, workPrefix));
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
    const head = run('git', ['rev-parse', 'HEAD'], gitOptions);
    warnIfDirty(run('git', ['status', '--porcelain'], gitOptions));
    // Copy construction must not execute a contributor's Git hooks; install may set up this repo's own hooks later.
    const noHooks = ['-c', `core.hooksPath=${hooks}`];
    run('git', [...noHooks, 'clone', '--quiet', '--no-hardlinks', '--no-checkout', root, copy], {
      env,
      stdio: 'inherit',
    });
    run('git', [...noHooks, 'checkout', '--quiet', '--detach', head], {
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
      run('pnpm', args, { cwd: copy, env, stdio: 'inherit' });
    }
    success = true;
  } finally {
    if (keep) {
      writeFileSync(join(work, keptMarker), '');
      console.log(`Kept isolated work directory: ${work}`);
    } else {
      rmSync(work, { recursive: true, force: true });
      console.log(
        `Removed isolated work directory: ${work}${success ? '' : ' (rerun with --keep to inspect a failure)'}`,
      );
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
