/**
 * Runs generated programs in real shells, confined, so that a fix's effect on
 * behaviour can be observed.
 *
 * The confinement is by construction first: the generator emits only shell
 * builtins and `cat`, writes no files and leaves nothing running (see
 * `generator.mjs`). The sandbox then makes a mistake there harmless rather
 * than damaging: each program runs with an empty environment except a `PATH`
 * holding only `cat`, inside a private scratch directory holding only the
 * directories the generator may `cd` into, with fixed standard input, a
 * fixed UTF-8 locale and a hard timeout.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SANDBOX_DIRS, STDIN_TEXT } from './generator.mjs';

/** Milliseconds a program may run; generated programs finish in a few. */
const TIMEOUT_MS = 2000;

/**
 * The absolute path of `command` on the fuzzer's own `PATH`, resolved once:
 * programs run with a `PATH` that holds only `cat`, so the shell running them
 * must be named by path.
 */
function which(command) {
  const result = spawnSync('sh', ['-c', 'command -v "$1"', 'sh', command], { encoding: 'utf8' });
  const path = result.stdout.trim();
  if (result.status !== 0 || !path.startsWith('/')) throw new Error(`${command} is not installed`);
  return path;
}

/** The oldest Bash the generated programs are known to run under; 3.2 misreads them. */
const MINIMUM_BASH_MAJOR = 5;

/**
 * Why the real-shell properties cannot run here, or `null` when they can: the
 * first `bash` on `PATH` is too old (as on a stock Mac) or `bash` or `dash` is
 * missing. On CI this throws instead, so that CI never skips them unnoticed.
 */
export function shellsUnavailable() {
  const problems = [];
  try {
    const version = spawnSync(which('bash'), ['-c', 'echo "${BASH_VERSINFO[0]}"'], {
      encoding: 'utf8',
    });
    const major = Number(version.stdout.trim());
    if (major < MINIMUM_BASH_MAJOR) {
      problems.push(
        `the first bash on PATH is version ${major}, and the programs need ${MINIMUM_BASH_MAJOR} or later (on macOS: brew install bash)`,
      );
    }
  } catch {
    problems.push('bash is not installed');
  }
  try {
    which('dash');
  } catch {
    problems.push('dash is not installed');
  }
  if (problems.length === 0) return null;
  const reason = problems.join('; ');
  if (process.env.CI) throw new Error(`CI must run the real-shell properties: ${reason}`);
  return reason;
}

/** The shells a program of each dialect runs under, as `[label, argv prefix]`. */
export const SHELLS = {
  bash: [['bash', ['bash']]],
  posix: [
    ['dash', ['dash']],
    ['bash --posix', ['bash', '--posix']],
  ],
};

/**
 * A private scratch area: `root` is the working directory programs run in,
 * and `script` the file their text is written to (outside `root`, so a glob
 * in the program never sees it). `dispose` removes it all.
 */
export function createSandbox() {
  const base = mkdtempSync(join(tmpdir(), 'eslint-sh-fuzz-'));
  const root = join(base, 'cwd');
  const bin = join(base, 'bin');
  mkdirSync(root);
  mkdirSync(bin);
  for (const dir of SANDBOX_DIRS) mkdirSync(join(root, dir), { recursive: true });
  symlinkSync(which('cat'), join(bin, 'cat'));
  const resolved = new Map();
  const resolve = (command) => {
    if (!resolved.has(command)) resolved.set(command, which(command));
    return resolved.get(command);
  };
  const script = join(base, 'program');
  const env = { PATH: bin, HOME: root, LC_ALL: 'C.UTF-8', LANG: 'C.UTF-8' };

  /**
   * Runs `text` under the shell `argv` (`['bash']`, `['dash']`, ...) and
   * returns what it observably did: exit status (or signal), stdout and
   * stderr.
   */
  function run(argv, text) {
    writeFileSync(script, text);
    const result = spawnSync(resolve(argv[0]), [...argv.slice(1), script], {
      cwd: root,
      env,
      input: STDIN_TEXT,
      timeout: TIMEOUT_MS,
      encoding: 'utf8',
      killSignal: 'SIGKILL',
    });
    return {
      status: result.status,
      signal: result.signal,
      timedOut: result.error?.code === 'ETIMEDOUT',
      // The script's own path appears in shell error messages; it is not behaviour.
      stdout: result.stdout.replaceAll(script, '<script>'),
      stderr: result.stderr.replaceAll(script, '<script>'),
    };
  }

  return { run, dispose: () => rmSync(base, { recursive: true, force: true }) };
}
