/**
 * Issue #211, criterion 4: the README's "Continuous integration" section cannot drift. The
 * workflow is extracted from the README, parsed as YAML, linted with actionlint, and checked
 * against the action versions and Node major this repository's own workflows use. The commands it
 * documents (the eslint step, the shellcheck step, and the pre-commit hook) run for real against
 * scratch projects created under the OS temp directory, so a documented command that breaks on a
 * space in a file name, an empty folder, or an extensionless script fails here. Expected exit
 * codes are the ones the README's table states.
 *
 * actionlint and shellcheck are external binaries. On CI (`CI` set) a missing binary fails the
 * test; elsewhere the dependent tests skip with a visible message.
 *
 * @see https://docs.github.com/en/actions/writing-workflows/workflow-syntax-for-github-actions
 * @see https://eslint.org/docs/latest/use/command-line-interface#exit-codes
 * @see https://github.com/rhysd/actionlint
 * @see https://www.shellcheck.net/wiki/SC2148
 * @see https://git-scm.com/docs/githooks#_pre_commit
 */
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format } from 'prettier';
import { afterAll, beforeAll, describe, expect, it, type TestContext } from 'vitest';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = join(packageDir, '..', '..');
const readme = readFileSync(join(packageDir, 'README.md'), 'utf8');
/** Only the CI section, so other sections' fences are never mistaken for the workflow. */
const ciSection = readme.split('## Continuous integration')[1]?.split('## Editor setup')[0] ?? '';
const workflow = /```yaml\n([\s\S]*?)\n```/.exec(ciSection)?.[1] ?? '';
/** The pre-commit hook exactly as printed: the CI section's only `sh` fence. */
const hook = /```sh\n(#!\/bin\/sh\n[\s\S]*?)\n```/.exec(ciSection)?.[1] ?? '';
const editorSection = readme.split('## Editor setup')[1]?.split('## Troubleshooting')[0] ?? '';
const settingsJson = /```json\n([\s\S]*?)\n```/.exec(editorSection)?.[1] ?? '';

/** The `run:` command of the workflow step with the given `name`, block scalars included. */
function stepRun(yaml: string, name: string): string {
  const match = new RegExp(`name: ${name}\\n(\\s+)run: (\\|\\n)?`).exec(yaml);
  if (!match) return '';
  const rest = yaml.slice(match.index + match[0].length);
  if (!match[2]) return rest.split('\n')[0];
  const indent = `${match[1]}  `;
  const lines: string[] = [];
  for (const line of rest.split('\n')) {
    if (!line.startsWith(indent)) break;
    lines.push(line.slice(indent.length));
  }
  return lines.join('\n');
}

const lintCommand = stepRun(workflow, 'eslint-sh');
const shellcheckStep = stepRun(workflow, 'shellcheck');

/** The repository's own workflows: the source of truth for action versions readers should copy. */
const repoWorkflows = ['ci.yml', 'release.yml']
  .map((file) => readFileSync(join(repoRoot, '.github', 'workflows', file), 'utf8'))
  .join('\n');
const repoNodeMajor = /^(\d+)\./.exec(readFileSync(join(repoRoot, '.nvmrc'), 'utf8'))?.[1];

/**
 * The repository's own pins, `owner/repo` to `{ sha, major }`. Each `uses:` there is a full commit
 * SHA with the release it came from as a trailing `# vX.Y.Z` comment (issue #222).
 */
function repoPins(reference: string): Map<string, { sha: string; major: string }> {
  const pins = new Map<string, { sha: string; major: string }>();
  for (const [, action, sha, major] of reference.matchAll(
    /uses:\s*([\w.-]+\/[\w.-]+)@([0-9a-f]{40}) # (v\d+)\.\d+\.\d+\s*$/gm,
  )) {
    if (action && sha && major) pins.set(action, { sha, major });
  }
  return pins;
}

/**
 * Describes every way a workflow's `uses:` refs or `node-version` disagree with the repository's
 * own workflows and `.nvmrc`. A README ref may be the major tag (`@v4`) of the release the
 * repository pins, or the pinned SHA itself. Empty means they agree.
 */
function versionProblems(candidate: string, reference: string, nodeMajor: string): string[] {
  const problems: string[] = [];
  const pins = repoPins(reference);
  for (const [, use] of candidate.matchAll(/uses:\s*(\S+)/g)) {
    const [action = '', ref = ''] = use.split('@');
    const pin = pins.get(action);
    if (!pin || (ref !== pin.major && ref !== pin.sha)) {
      problems.push(`${use} is not a version the repository's workflows use`);
    }
  }
  for (const [, version] of candidate.matchAll(/node-version:\s*(\S+)/g)) {
    if (version !== nodeMajor) {
      problems.push(`node-version ${version} is not the repository's Node major ${nodeMajor}`);
    }
  }
  return problems;
}

/** Whether a spawned tool was missing from PATH rather than failing. */
function isMissing(result: ReturnType<typeof spawnSync>): boolean {
  return (result.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
}

/** Fails on CI when a required external binary is absent; elsewhere skips with a message. */
function missingTool(ctx: TestContext, tool: string): never {
  if (process.env.CI) {
    throw new Error(`${tool} must be installed on CI but was not found on PATH`);
  }
  console.warn(`SKIPPED: ${tool} is not installed locally; CI requires it.`);
  return ctx.skip(`${tool} is not installed`);
}

const scratchDirs: string[] = [];

/**
 * A scratch directory under the OS temp folder with the README's quickstart config and `eslint` /
 * `eslint-sh` symlinked into `node_modules`, so the documented commands resolve them the way a
 * consumer's install would.
 */
function makeProject(): string {
  const dir = mkdtempSync(join(tmpdir(), 'eslint-sh-readme-ci-'));
  scratchDirs.push(dir);
  writeFileSync(
    join(dir, 'eslint.config.mjs'),
    [
      "import { defineConfig } from 'eslint/config';",
      "import sh from 'eslint-sh';",
      'export default defineConfig([',
      "  { files: ['**/*.sh', '**/*.bash', 'bin/?*'], extends: [sh.configs.recommended] },",
      ']);',
      '',
    ].join('\n'),
  );
  mkdirSync(join(dir, 'node_modules', '.bin'), { recursive: true });
  const eslintPackage = realpathSync(join(packageDir, 'node_modules', 'eslint'));
  symlinkSync(eslintPackage, join(dir, 'node_modules', 'eslint'));
  symlinkSync(packageDir, join(dir, 'node_modules', 'eslint-sh'));
  symlinkSync(join(eslintPackage, 'bin', 'eslint.js'), join(dir, 'node_modules', '.bin', 'eslint'));
  return dir;
}

/** Writes a file (creating parent folders) in a scratch project. */
function put(dir: string, path: string, content: string, executable = false): void {
  mkdirSync(join(dir, path, '..'), { recursive: true });
  writeFileSync(join(dir, path), content);
  if (executable) chmodSync(join(dir, path), 0o755);
}

/** Runs a command in `cwd` with git isolated from the developer's global config and hooks. */
function run(
  cwd: string,
  command: string,
  args: readonly string[],
): { status: number | null; output: string; missing: boolean } {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    timeout: 120_000,
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null',
    },
  });
  return {
    status: result.status,
    output: result.stdout + result.stderr,
    missing: isMissing(result),
  };
}

/** Runs actionlint, spawned by its literal name (knip's `ignoreBinaries` covers it: CI installs it). */
function lintWorkflow(file: string): { status: number | null; output: string; missing: boolean } {
  const result = spawnSync('actionlint', [file], { encoding: 'utf8' });
  return {
    status: result.status,
    output: result.stdout + result.stderr,
    missing: isMissing(result),
  };
}

/** Initializes a git repository in `dir` that uses only its own `.git/hooks`. */
function gitInit(dir: string): void {
  for (const args of [
    ['init', '-q'],
    ['config', 'user.email', 'test@example.com'],
    ['config', 'user.name', 'Test'],
    ['config', 'core.hooksPath', '.git/hooks'],
  ]) {
    expect(run(dir, 'git', args).status).toBe(0);
  }
}

/** Stages the given paths and commits, returning the commit's exit status and output. */
function commit(dir: string, paths: readonly string[]): { status: number | null; output: string } {
  expect(run(dir, 'git', ['add', '--', ...paths]).status).toBe(0);
  return run(dir, 'git', ['commit', '-q', '-m', 'test']);
}

const CLEAN = '#!/usr/bin/env bash\nset -euo pipefail\necho ok\n';
const WARNS = '#!/usr/bin/env bash\nset -euo pipefail\nfor f in $@; do echo "$f"; done\n';

let projectDir: string;

beforeAll(() => {
  projectDir = makeProject();
  put(projectDir, 'bin/deploy', CLEAN, true);
});

afterAll(() => {
  for (const dir of scratchDirs) rmSync(dir, { recursive: true, force: true });
});

describe('README continuous-integration workflow (issue #211)', () => {
  it('is syntactically valid YAML in canonical form', async () => {
    expect(workflow).not.toBe('');
    // prettier's YAML parser throws on a syntax error; equality shows the sample is canonical.
    expect(await format(workflow, { parser: 'yaml' })).toBe(`${workflow}\n`);
  });

  it('passes actionlint, and actionlint rejects a corrupted copy', (ctx) => {
    const dir = mkdtempSync(join(tmpdir(), 'eslint-sh-readme-actionlint-'));
    scratchDirs.push(dir);
    const good = join(dir, 'good.yml');
    const bad = join(dir, 'bad.yml');
    writeFileSync(good, `${workflow}\n`);
    writeFileSync(bad, `${workflow.replace('runs-on:', 'runs_on:')}\n`);
    const result = lintWorkflow(good);
    if (result.missing) return missingTool(ctx, 'actionlint');
    expect(result.output).toBe('');
    expect(result.status).toBe(0);
    // A README workflow with `runs_on` must not slip through.
    const rejected = lintWorkflow(bad);
    expect(rejected.status).toBe(1);
    expect(rejected.output).toContain('runs_on');
    return undefined;
  }, 120_000);

  it('uses the action versions and Node major the repository itself uses', () => {
    expect(repoNodeMajor).toBe('22');
    // Every action the README names is one the repository pins, so the comparison is not vacuous.
    expect([...repoPins(repoWorkflows).keys()]).toEqual(
      expect.arrayContaining(['actions/checkout', 'actions/setup-node']),
    );
    expect(versionProblems(workflow, repoWorkflows, repoNodeMajor ?? '')).toEqual([]);
  });

  it('accepts the pinned SHA and rejects an unpinned or different SHA', () => {
    const sha = repoPins(repoWorkflows).get('actions/checkout')?.sha ?? '';
    expect(sha).toMatch(/^[0-9a-f]{40}$/);
    const pinned = workflow.replace('actions/checkout@v4', `actions/checkout@${sha}`);
    expect(versionProblems(pinned, repoWorkflows, repoNodeMajor ?? '')).toEqual([]);
    const other = workflow.replace('actions/checkout@v4', `actions/checkout@${'0'.repeat(40)}`);
    expect(versionProblems(other, repoWorkflows, repoNodeMajor ?? '')).toEqual([
      `actions/checkout@${'0'.repeat(40)} is not a version the repository's workflows use`,
    ]);
  });

  it('grants the job a read-only token', () => {
    expect(workflow).toMatch(/^permissions:\n {2}contents: read\n/m);
  });

  it('flags a nonexistent action version and an unsupported Node version', () => {
    const stale = workflow
      .replace('actions/checkout@v4', 'actions/checkout@v999')
      .replace('node-version: 22', 'node-version: 8');
    expect(versionProblems(stale, repoWorkflows, repoNodeMajor ?? '')).toEqual([
      "actions/checkout@v999 is not a version the repository's workflows use",
      "node-version 8 is not the repository's Node major 22",
    ]);
  });

  it('installs with npm ci and lints with --max-warnings 0, as the README prose states', () => {
    expect(workflow).toContain('- run: npm ci');
    expect(lintCommand).toBe('npx eslint . --max-warnings 0');
  });

  it('exits 0 on a clean tree that includes an extensionless script', () => {
    expect(run(projectDir, 'npx', lintCommand.split(' ').slice(1))).toMatchObject({
      status: 0,
      output: '',
    });
  }, 120_000);

  it('exits 1 when a warning exceeds --max-warnings 0, and 0 without the flag', () => {
    const dir = makeProject();
    put(dir, 'scripts/warns.sh', WARNS);
    const [, ...args] = lintCommand.split(' ');
    const strict = run(dir, 'npx', args);
    expect(strict.status).toBe(1);
    expect(strict.output).toContain('sh/quote-expansions');
    expect(strict.output).toContain('ESLint found too many warnings (maximum: 0).');
    // Dropping the README's flag: the same warning alone leaves the exit code 0.
    const flagIndex = args.indexOf('--max-warnings');
    expect(flagIndex).toBeGreaterThan(-1);
    expect(run(dir, 'npx', args.slice(0, flagIndex)).status).toBe(0);
  }, 120_000);

  it('exits 1 on an error in an extensionless script', () => {
    const dir = makeProject();
    put(dir, 'bin/broken', 'echo hi\n');
    const result = run(dir, 'npx', lintCommand.split(' ').slice(1));
    expect(result.status).toBe(1);
    expect(result.output).toContain('sh/require-shebang');
  }, 120_000);

  it('exits 2 when a CLI pattern matches no files', () => {
    expect(run(projectDir, 'npx', ['eslint', 'nothing-here/*.sh']).status).toBe(2);
  }, 120_000);
});

describe('README shellcheck step (issue #211)', () => {
  /** Runs the printed step the way GitHub Actions runs a bash `run:` block. */
  function runStep(dir: string): { status: number | null; output: string; missing: boolean } {
    const result = run(dir, 'bash', ['-e', '-o', 'pipefail', '-c', shellcheckStep]);
    // A missing shellcheck surfaces as exit 127 from inside the pipeline, not as a spawn error.
    return { ...result, missing: /shellcheck: (command )?not found/.test(result.output) };
  }

  it('does nothing in a project with no scripts folders', (ctx) => {
    expect(shellcheckStep).toContain('shellcheck');
    const dir = makeProject();
    gitInit(dir);
    put(dir, 'README.txt', 'docs\n');
    expect(run(dir, 'git', ['add', '--', 'README.txt']).status).toBe(0);
    const result = runStep(dir);
    if (result.missing) return missingTool(ctx, 'shellcheck');
    expect(result).toMatchObject({ status: 0, output: '' });
    return undefined;
  }, 120_000);

  it('checks a name with a space and an extensionless script, and exits 0 when clean', (ctx) => {
    const dir = makeProject();
    gitInit(dir);
    put(dir, 'scripts/my script.sh', CLEAN);
    put(dir, 'bin/deploy', CLEAN, true);
    expect(run(dir, 'git', ['add', '--', 'scripts/my script.sh', 'bin/deploy']).status).toBe(0);
    const result = runStep(dir);
    if (result.missing) return missingTool(ctx, 'shellcheck');
    expect(result).toMatchObject({ status: 0, output: '' });
    return undefined;
  }, 120_000);

  it('checks a file name starting with a dash', (ctx) => {
    const dir = makeProject();
    gitInit(dir);
    put(dir, '-dash.sh', 'echo hi\n');
    expect(run(dir, 'git', ['add', '--', '-dash.sh']).status).toBe(0);
    const result = runStep(dir);
    if (result.missing) return missingTool(ctx, 'shellcheck');
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('SC2148');
    return undefined;
  }, 120_000);

  it('fails SC2148 on an extensionless file with no shebang, as the README says', (ctx) => {
    const dir = makeProject();
    gitInit(dir);
    put(dir, 'bin/noshebang', 'echo hi\n', true);
    expect(run(dir, 'git', ['add', '--', 'bin/noshebang']).status).toBe(0);
    const result = runStep(dir);
    if (result.missing) return missingTool(ctx, 'shellcheck');
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('SC2148');
    return undefined;
  }, 120_000);
});

describe('README pre-commit hook (issue #211)', () => {
  /** A repository whose `pre-commit` hook is the README's text, byte for byte. */
  function makeHookedRepo(): string {
    expect(hook).toContain('xargs -0');
    const dir = makeProject();
    gitInit(dir);
    put(dir, '.git/hooks/pre-commit', `${hook}\n`, true);
    return dir;
  }

  it('commits a clean script whose name contains a space', () => {
    const dir = makeHookedRepo();
    put(dir, 'scripts/my script.sh', CLEAN);
    expect(commit(dir, ['scripts/my script.sh'])).toMatchObject({ status: 0, output: '' });
  }, 120_000);

  it('treats a staged file name starting with a dash as a path, not an option', () => {
    // ESLint's CLI honours `--` (optionator), so the hook's `--` makes `-dash.sh` a file argument.
    const dir = makeHookedRepo();
    put(dir, '-dash.sh', 'echo hi\n');
    const blocked = commit(dir, ['-dash.sh']);
    expect(blocked.status).not.toBe(0);
    expect(blocked.output).toContain('sh/require-shebang');
    put(dir, '-dash.sh', CLEAN);
    expect(commit(dir, ['-dash.sh'])).toMatchObject({ status: 0, output: '' });
  }, 120_000);

  it('commits a clean extensionless script', () => {
    const dir = makeHookedRepo();
    put(dir, 'bin/deploy', CLEAN, true);
    expect(commit(dir, ['bin/deploy']).status).toBe(0);
  }, 120_000);

  it('blocks a commit with an extensionless script that has errors', () => {
    const dir = makeHookedRepo();
    put(dir, 'bin/staged', 'echo hi\n', true);
    const result = commit(dir, ['bin/staged']);
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('sh/require-shebang');
  }, 120_000);

  it('blocks a commit with an erroring script whose name contains a space', () => {
    const dir = makeHookedRepo();
    put(dir, 'scripts/my script.sh', 'echo hi\n');
    const result = commit(dir, ['scripts/my script.sh']);
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('sh/require-shebang');
  }, 120_000);

  it('does nothing when no shell file is staged', () => {
    const dir = makeHookedRepo();
    put(dir, 'README.txt', 'docs\n');
    expect(commit(dir, ['README.txt'])).toMatchObject({ status: 0, output: '' });
  }, 120_000);
});

describe('README editor settings (issue #211)', () => {
  it('are valid JSON naming the shellscript language id', () => {
    const settings = JSON.parse(settingsJson) as Record<string, unknown>;
    expect(settings['eslint.validate']).toEqual(['shellscript']);
    expect(settings['editor.codeActionsOnSave']).toEqual({ 'source.fixAll.eslint': 'explicit' });
  });
});
