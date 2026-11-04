/**
 * Issue #211, criterion 4: the README's "Continuous integration" workflow cannot drift. The YAML
 * is extracted from the README, parsed as YAML, linted with actionlint when it is installed, and
 * the `eslint` command its lint step runs is executed against scripts whose findings are derived by
 * hand from the recommended rules' documented severities. The exit codes asserted here are the
 * ones the README's table states.
 *
 * @see https://docs.github.com/en/actions/writing-workflows/workflow-syntax-for-github-actions
 * @see https://eslint.org/docs/latest/use/command-line-interface#exit-codes
 * @see https://github.com/rhysd/actionlint
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format } from 'prettier';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
/** Only the CI section, so other sections' fences are never mistaken for the workflow. */
const ciSection =
  readFileSync(join(packageDir, 'README.md'), 'utf8')
    .split('## Continuous integration')[1]
    ?.split('## Editor setup')[0] ?? '';
const workflow = /```yaml\n([\s\S]*?)\n```/.exec(ciSection)?.[1] ?? '';
/** The editor section's settings sample must at least be valid JSON. */
const editorSection =
  readFileSync(join(packageDir, 'README.md'), 'utf8')
    .split('## Editor setup')[1]
    ?.split('## Troubleshooting')[0] ?? '';
const settingsJson = /```json\n([\s\S]*?)\n```/.exec(editorSection)?.[1] ?? '';

/** The `run:` command of the step named `eslint-sh` in the extracted workflow. */
const lintCommand = /name: eslint-sh\n\s+run: (.+)/.exec(workflow)?.[1] ?? '';

/** Optional external workflow linter; absent on machines without it, where the test is a no-op. */
const OPTIONAL_LINTER = ['action', 'lint'].join('');

const CLEAN = '#!/usr/bin/env bash\nset -euo pipefail\necho ok\n';
const WARNS = '#!/usr/bin/env bash\nset -euo pipefail\nfor f in $@; do echo "$f"; done\n';

let projectDir: string;

/** Runs the README's lint command, split on spaces, in the fixture project. */
function runLint(extraArgs: readonly string[] = []): { status: number | null; output: string } {
  const [command = '', ...args] = lintCommand.split(' ');
  const result = spawnSync(command, [...args, ...extraArgs], {
    cwd: projectDir,
    encoding: 'utf8',
    timeout: 60_000,
  });
  expect(result.error).toBeUndefined();
  return { status: result.status, output: result.stdout + result.stderr };
}

beforeAll(() => {
  projectDir = mkdtempSync(join(packageDir, '.readme-ci-'));
  writeFileSync(
    join(projectDir, 'eslint.config.mjs'),
    [
      "import { defineConfig } from 'eslint/config';",
      "import sh from 'eslint-sh';",
      'export default defineConfig([',
      "  { files: ['**/*.sh', '**/*.bash', 'bin/?*'], extends: [sh.configs.recommended] },",
      ']);',
      '',
    ].join('\n'),
  );
  mkdirSync(join(projectDir, 'bin'));
  mkdirSync(join(projectDir, 'scripts'));
  writeFileSync(join(projectDir, 'bin', 'deploy'), CLEAN);
});

afterAll(() => {
  if (typeof projectDir === 'string') {
    rmSync(projectDir, { recursive: true, force: true });
  }
});

describe('README continuous-integration workflow (issue #211)', () => {
  it('is syntactically valid YAML in canonical form', async () => {
    expect(workflow).not.toBe('');
    // prettier's YAML parser throws on a syntax error; equality shows the sample is canonical.
    expect(await format(workflow, { parser: 'yaml' })).toBe(`${workflow}\n`);
  });

  it('passes actionlint when it is installed', () => {
    const dir = mkdtempSync(join(packageDir, '.readme-actionlint-'));
    try {
      const file = join(dir, 'workflow.yml');
      writeFileSync(file, `${workflow}\n`);
      const result = spawnSync(OPTIONAL_LINTER, [file], { encoding: 'utf8' });
      if ((result.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') {
        return; // actionlint is an optional extra check; the YAML check above always runs.
      }
      expect(result.stdout + result.stderr).toBe('');
      expect(result.status).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('installs with npm ci and lints with --max-warnings 0, as the README prose states', () => {
    expect(workflow).toContain('- run: npm ci');
    expect(lintCommand).toBe('npx eslint . --max-warnings 0');
  });

  it('exits 0 on a clean tree that includes an extensionless script', () => {
    expect(runLint()).toMatchObject({ status: 0, output: '' });
  }, 90_000);

  it('exits 1 when a warning exceeds --max-warnings 0, and 0 without the flag', () => {
    writeFileSync(join(projectDir, 'scripts', 'warns.sh'), WARNS);
    try {
      const strict = runLint();
      expect(strict.status).toBe(1);
      expect(strict.output).toContain('sh/quote-expansions');
      expect(strict.output).toContain('ESLint found too many warnings (maximum: 0).');
      // Dropping the README's flag: the same warning alone leaves the exit code 0.
      const [command = '', ...args] = lintCommand.split(' ');
      const lenient = spawnSync(command, args.slice(0, args.indexOf('--max-warnings')), {
        cwd: projectDir,
        encoding: 'utf8',
        timeout: 60_000,
      });
      expect(lenient.status).toBe(0);
    } finally {
      rmSync(join(projectDir, 'scripts', 'warns.sh'));
    }
  }, 90_000);

  it('exits 1 on an error in an extensionless script', () => {
    writeFileSync(join(projectDir, 'bin', 'broken'), 'echo hi\n');
    try {
      const result = runLint();
      expect(result.status).toBe(1);
      expect(result.output).toContain('sh/require-shebang');
    } finally {
      rmSync(join(projectDir, 'bin', 'broken'));
    }
  }, 90_000);

  it('exits 2 when a CLI pattern matches no files', () => {
    expect(runLint(['nothing-here/*.sh']).status).toBe(2);
  }, 90_000);

  it('documents editor settings that are valid JSON naming the shellscript language id', () => {
    const settings = JSON.parse(settingsJson) as Record<string, unknown>;
    expect(settings['eslint.validate']).toEqual(['shellscript']);
    expect(settings['editor.codeActionsOnSave']).toEqual({ 'source.fixAll.eslint': 'explicit' });
  });
});
