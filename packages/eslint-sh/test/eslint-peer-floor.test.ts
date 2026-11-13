/**
 * The packed packages must load their recommended configurations and lint through the real
 * CLI at the lowest ESLint version their peer ranges promise. The floor also guarantees that
 * ESLint rejects a shell rule enabled for JavaScript via rule `meta.languages`.
 *
 * @see https://eslint.org/blog/2026/04/eslint-v10.2.0-released/ — language-aware rules
 * @see https://docs.npmjs.com/cli/v10/commands/npm-pack
 * @see https://docs.npmjs.com/cli/v11/configuring-npm/package-json#peerdependencies
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { candidateDependencyOverrides } from '../../eslint-plugin/test/candidate/dependencies.js';
import {
  assertCandidatePackage,
  readCandidateReceipt,
  resolveCandidatePackage,
} from '../../eslint-plugin/test/candidate/receipt.js';

const umbrellaDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const pluginDir = join(umbrellaDir, '..', 'eslint-plugin');
const packages = [
  { name: '@eslint-sh/eslint-plugin', dir: pluginDir },
  { name: 'eslint-sh', dir: umbrellaDir },
] as const;

/** Extracts the inclusive floor only for the supported nonzero-major caret shape. */
function peerFloor(dir: string): string {
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    peerDependencies?: { eslint?: string };
  };
  const range = manifest.peerDependencies?.eslint;
  const match = typeof range === 'string' ? /^\^([1-9]\d*)\.(\d+)\.(\d+)$/.exec(range) : null;
  if (!match) throw new Error(`unsupported eslint peer range ${JSON.stringify(range)}`);
  return match.slice(1).join('.');
}

/** Runs npm with a bounded wait and identifies the failed operation. */
function npm(args: string[], cwd: string, timeout: number): string {
  try {
    return execFileSync('npm', args, { cwd, encoding: 'utf8', timeout });
  } catch (error) {
    throw new Error(`npm ${args[0] ?? ''} failed`, { cause: error });
  }
}

/** Packs the built package into the temporary project’s artifact directory. */
function pack(dir: string, destination: string): string {
  const output = npm(
    ['pack', '--json', '--ignore-scripts', '--pack-destination', destination],
    dir,
    30_000,
  );
  const entries = JSON.parse(output.slice(output.indexOf('['))) as { filename: string }[];
  if (!entries[0]) throw new Error('npm pack produced no tarball');
  return join(destination, entries[0].filename);
}

let scratch: string;
let project: string;
let floor: string;

/** Runs the installed CLI and retains its status and both output streams. */
function lint(config: string, file: string) {
  const result = spawnSync(
    join(project, 'node_modules', '.bin', 'eslint'),
    ['--config', config, '--format', 'json', file],
    { cwd: project, encoding: 'utf8', timeout: 8_000 },
  );
  if (result.error) throw new Error(`eslint ${file} failed`, { cause: result.error });
  return result;
}

describe('packed packages at the ESLint peer floor', () => {
  beforeAll(() => {
    floor = peerFloor(pluginDir);
    expect(peerFloor(umbrellaDir)).toBe(floor);
    scratch = mkdtempSync(join(tmpdir(), 'eslint-sh-peer-floor-'));
    project = join(scratch, 'project');
    const packs = join(scratch, 'packs');
    mkdirSync(project);
    mkdirSync(packs);
    const plugin = pack(pluginDir, packs);
    const umbrella = pack(umbrellaDir, packs);
    writeFileSync(
      join(project, 'package.json'),
      JSON.stringify({
        name: 'eslint-peer-floor-fixture',
        version: '1.0.0',
        private: true,
        type: 'module',
        dependencies: {
          eslint: floor,
          '@eslint-sh/eslint-plugin': `file:${plugin}`,
          'eslint-sh': `file:${umbrella}`,
        },
        // npm pack retains the umbrella's workspace protocol; resolve it to this packed plugin.
        overrides: {
          '@eslint-sh/eslint-plugin': '$@eslint-sh/eslint-plugin',
          ...candidateDependencyOverrides(),
        },
      }),
    );
    npm(['install', '--no-audit', '--no-fund'], project, 120_000);
    const requireFromProject = createRequire(join(project, 'package.json'));
    for (const [name, variable] of [
      ['sh-ast', 'SH_AST_CANDIDATE_RECEIPT'],
      ['sh-analysis', 'SH_ANALYSIS_CANDIDATE_RECEIPT'],
    ] as const) {
      if (process.env[variable]) {
        const importer = requireFromProject.resolve('@eslint-sh/eslint-plugin');
        assertCandidatePackage(
          readCandidateReceipt(process.env[variable], name),
          resolveCandidatePackage(importer, name),
          false,
        );
      }
    }
    for (const [index, pkg] of packages.entries()) {
      writeFileSync(
        join(project, `config-${String(index)}.mjs`),
        `import sh from '${pkg.name}';\nexport default [{ ...sh.configs.recommended, files: ['**/*.sh'] }];\n`,
      );
    }
    writeFileSync(
      join(project, 'js.config.mjs'),
      `import sh from '@eslint-sh/eslint-plugin';\nexport default [{ files: ['**/*.js'], plugins: { sh }, rules: { 'sh/require-strict-mode': 'error' } }];\n`,
    );
    writeFileSync(join(project, 'dirty.sh'), '#!/usr/bin/env bash\necho hi\n');
    writeFileSync(join(project, 'clean.sh'), '#!/usr/bin/env bash\nset -euo pipefail\necho hi\n');
    writeFileSync(join(project, 'ordinary.js'), 'const value = 1;\n');
  }, 240_000);

  afterAll(() => {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  });

  it('installs the exact declared floor', () => {
    const installed = JSON.parse(
      readFileSync(join(project, 'node_modules/eslint/package.json'), 'utf8'),
    ) as { version: string };
    expect(installed.version).toBe(floor);
  });

  it.each(packages)(
    '$name recommended config reports a missing strict mode and accepts a clean script',
    ({ name }) => {
      const index = packages.findIndex((pkg) => pkg.name === name);
      const dirty = lint(`config-${String(index)}.mjs`, 'dirty.sh');
      expect(dirty.status, dirty.stderr).toBe(1);
      const results = JSON.parse(dirty.stdout) as {
        messages: { ruleId: string; message: string }[];
      }[];
      expect(results[0]?.messages.map(({ ruleId, message }) => ({ ruleId, message }))).toEqual([
        {
          ruleId: 'sh/require-strict-mode',
          message:
            'Enable strict mode with `set -euo pipefail` within the first 5 statements; not enabled: errexit, nounset, pipefail.',
        },
      ]);
      const clean = lint(`config-${String(index)}.mjs`, 'clean.sh');
      expect(clean.status, clean.stderr).toBe(0);
      expect((JSON.parse(clean.stdout) as { messages: unknown[] }[])[0]?.messages).toEqual([]);
    },
    20_000,
  );

  it('rejects a shell rule configured for JavaScript', () => {
    const result = lint('js.config.mjs', 'ordinary.js');
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(
      /The\s+following\s+rules\s+do\s+not\s+support\s+the\s+language\s+"js\/js":\s*-\s*"sh\/require-strict-mode"/,
    );
  }, 10_000);
});
