/**
 * Runs the full contributor gate against committed HEAD in a fresh Git clone. Ancestor
 * project files and ambient Nx or color settings can change fixture resolution and output,
 * so the clone and its process environment are isolated. Invoke with
 * `pnpm run check:isolated-gate [--parent DIRECTORY] [--keep]`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import semver from 'semver';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const markers = ['node_modules', 'package.json', 'tsconfig.json', 'pnpm-workspace.yaml'];

/** Reject inherited package and TypeScript context through every ancestor, including root. */
export function assertIsolatedAncestors(target) {
  let directory = resolve(target);
  while (true) {
    for (const marker of markers) {
      const path = join(directory, marker);
      if (existsSync(path)) throw new Error(`Isolation blocked by ${path}`);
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

/** Remove inherited color and Nx behavior; keep credentials, paths and package-manager settings. */
export function normalizeEnvironment(source, copy) {
  const env = Object.fromEntries(
    Object.entries(source).filter(
      ([key]) => key !== 'FORCE_COLOR' && key !== 'NO_COLOR' && !key.startsWith('NX_'),
    ),
  );
  env.NX_DAEMON = 'false';
  env.NX_SKIP_NX_CACHE = 'true';
  env.NX_WORKSPACE_DATA_DIRECTORY = join(copy, '.nx', 'workspace-data');
  env.NX_CACHE_DIRECTORY = join(copy, '.nx', 'cache');
  env.PATH = `${dirname(process.execPath)}${process.platform === 'win32' ? ';' : ':'}${env.PATH || ''}`;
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

/** Clone the exact commit, then retain failed copies for inspection. */
function main() {
  const { parent, keep } = parseArguments(process.argv.slice(2));
  const range = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).engines.node;
  if (!semver.satisfies(process.version, range))
    throw new Error(`Node ${process.version} does not satisfy engines.node ${range}`);
  const resolvedParent = realpathSync(parent);
  assertIsolatedAncestors(resolvedParent);
  const gitOptions = { cwd: root, encoding: 'utf8' };
  const head = run('git', ['rev-parse', 'HEAD'], gitOptions);
  warnIfDirty(run('git', ['status', '--porcelain'], gitOptions));
  const copy = mkdtempSync(join(resolvedParent, 'eslint-sh-gate-'));
  console.log(`Isolated copy: ${copy}`);
  let success = false;
  try {
    run('git', ['clone', '--quiet', '--no-hardlinks', '--no-checkout', root, copy], {
      stdio: 'inherit',
    });
    run('git', ['checkout', '--quiet', '--detach', head], { cwd: copy, stdio: 'inherit' });
    const env = normalizeEnvironment(process.env, copy);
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
    if (success && !keep) {
      rmSync(copy, { recursive: true, force: true });
      console.log(`Removed isolated copy: ${copy}`);
    } else console.log(`Kept isolated copy: ${copy}`);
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
