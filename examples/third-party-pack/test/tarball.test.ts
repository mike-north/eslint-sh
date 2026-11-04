/**
 * Issue #185, criteria 2 and 3: the pack works when the plugin arrives as a real tarball.
 *
 * Nothing here touches workspace sources of the plugin. The test packs
 * `@eslint-sh/eslint-plugin`, installs that tarball (plus `eslint`) into a fresh temp project,
 * compiles this pack's `src/` inside that project (so the pack type-checks against the *packed*
 * declaration rollups, not the workspace build), and lints fixtures through ESLint's real flat
 * config and CLI. Every expected position below is counted by hand from `fixtures/bad.sh`
 * (1-based line and column).
 *
 * Criterion → test mapping:
 *   - criterion 3, "pack the plugin, install into a temp project": `beforeAll`.
 *   - criterion 3, "lint a fixture with the pack through flat config": the `describe` blocks below.
 *   - criterion 2, one test per required piece: wrapper rule → `require-retry`; custom
 *     `DeclarationConvention` → `no-undeclared-commands` / `no-unused-declarations`;
 *     `ShellSourceCode` helpers → `no-world-writable-chmod`; autofix → `prefer-posix-function-syntax`
 *     and the stale-declaration fix; shared config → the config module the CLI loads.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRealTempDir } from './project-paths.js';

const packDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const pluginDir = join(packDir, '..', '..', 'packages', 'eslint-plugin');
/** The workspace package the plugin depends on at runtime, supplied from its own tarball. */
const astServicesDir = join(packDir, '..', '..', 'packages', 'ast-services');

/** The temp project the plugin tarball is installed into, and the directory holding the tarball. */
let projectDir: string;
let tarballDir: string;

/** What the shared config must look like in a consumer: extend the pack's `recommended` preset. */
const CONSUMER_CONFIG = `import { defineConfig } from 'eslint/config';
import pack from './pack/index.js';

export default defineConfig({
  files: ['scripts/**/*.sh'],
  extends: [pack.configs.recommended],
});
`;

/** A strict `nodenext` project that compiles the pack against the installed tarball. */
const PACK_TSCONFIG = {
  compilerOptions: {
    target: 'ES2022',
    module: 'nodenext',
    moduleResolution: 'nodenext',
    strict: true,
    exactOptionalPropertyTypes: true,
    verbatimModuleSyntax: true,
    skipLibCheck: false,
    types: [],
    outDir: 'pack',
    rootDir: 'pack-src',
  },
  include: ['pack-src'],
};

/** One ESLint message, reduced to the fields these tests assert on. */
interface Message {
  readonly ruleId: string | null;
  readonly line: number;
  readonly column: number;
  readonly endLine: number;
  readonly endColumn: number;
  readonly message: string;
}

/** One linted file: its messages and, under `--fix-dry-run`, the fixed text. */
interface FileResult {
  readonly messages: Message[];
  readonly output?: string;
}

/**
 * Runs the installed project's own `eslint` binary (never this repo's) on `files` and returns the
 * parsed JSON results keyed by project-relative path. `--fix-dry-run` reports fixed text without
 * writing it, so every test sees the pristine fixtures.
 */
function runEslint(
  files: readonly string[],
  extraArgs: readonly string[] = [],
): {
  status: number | null;
  stderr: string;
  byFile: Record<string, FileResult>;
} {
  const result = spawnSync(
    join(projectDir, 'node_modules', '.bin', 'eslint'),
    [...extraArgs, '--format', 'json', ...files],
    { cwd: projectDir, encoding: 'utf8' },
  );
  const results = JSON.parse(result.stdout) as (FileResult & { filePath: string })[];
  const byFile: Record<string, FileResult> = {};
  for (const entry of results) {
    byFile[entry.filePath.slice(projectDir.length + 1)] = {
      messages: entry.messages.map(({ ruleId, line, column, endLine, endColumn, message }) => ({
        ruleId,
        line,
        column,
        endLine,
        endColumn,
        message,
      })),
      ...(entry.output === undefined ? {} : { output: entry.output }),
    };
  }
  return { status: result.status, stderr: result.stderr, byFile };
}

/**
 * Packs one workspace package with pnpm into `destination` and returns the tarball's absolute
 * path. pnpm rewrites the plugin's `workspace:*` dependency on `@eslint-sh/ast-services` to that
 * package's version, as publishing does (`npm pack` would leave a range no installer outside
 * this workspace understands). `ignore-scripts` skips `prepack`; the declaration rollups are
 * produced beforehand by `check:api-report`, which this package's Nx `test` target depends on.
 *
 * @see https://pnpm.io/cli/pack — `--json` output shape and `workspace:` rewriting
 */
function pnpmPack(packageDir: string, destination: string): string {
  const stdout = execFileSync(
    'pnpm',
    ['pack', '--json', '--pack-destination', destination, '--config.ignore-scripts=true'],
    { cwd: packageDir, encoding: 'utf8' },
  );
  return (JSON.parse(stdout.slice(stdout.indexOf('{'))) as { filename: string }).filename;
}

beforeAll(() => {
  tarballDir = createRealTempDir(tmpdir(), 'example-pack-tarball-');
  const pluginTarball = pnpmPack(pluginDir, tarballDir);
  const astServicesTarball = pnpmPack(astServicesDir, tarballDir);

  projectDir = createRealTempDir(tmpdir(), 'example-pack-project-');
  writeFileSync(
    join(projectDir, 'package.json'),
    JSON.stringify({
      name: 'pack-consumer',
      version: '1.0.0',
      private: true,
      type: 'module',
      // Stands in for the registry copy of the plugin's dependency (see `pnpmPack`).
      overrides: { '@eslint-sh/ast-services': `file:${astServicesTarball}` },
    }),
  );
  execFileSync(
    'npm',
    ['install', '--no-audit', '--no-fund', 'eslint@^10', '@eslint/core@^1', pluginTarball],
    { cwd: projectDir, encoding: 'utf8' },
  );

  cpSync(join(packDir, 'src'), join(projectDir, 'pack-src'), { recursive: true });
  cpSync(join(packDir, 'test', 'fixtures'), join(projectDir, 'scripts'), { recursive: true });
  writeFileSync(join(projectDir, 'tsconfig.json'), JSON.stringify(PACK_TSCONFIG));
  writeFileSync(join(projectDir, 'eslint.config.js'), CONSUMER_CONFIG);

  const tsc = createRequire(join(packDir, 'package.json')).resolve('typescript/bin/tsc');
  const compiled = spawnSync(process.execPath, [tsc, '-p', 'tsconfig.json'], {
    cwd: projectDir,
    encoding: 'utf8',
  });
  // Compiling against the packed declarations is itself the first assertion.
  expect(`${compiled.stdout}${compiled.stderr}`).toBe('');
  expect(compiled.status).toBe(0);
}, 300_000);

afterAll(() => {
  for (const dir of [tarballDir, projectDir]) {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

const UNDECLARED_TAIL =
  " is used but not declared. Declare it with the project's declaration convention so the script's dependencies are stated up front.";

describe('the pack lints fixtures through the packed plugin and the shared config', () => {
  it('reports exactly the expected findings on bad.sh', () => {
    const { byFile, status, stderr } = runEslint(['scripts/bad.sh']);

    expect(stderr).toBe('');
    expect(status).toBe(1);
    expect(byFile['scripts/bad.sh'].messages).toEqual([
      {
        // custom DeclarationConvention: `# @dep jq` (line 3) is never run
        ruleId: 'sh/no-unused-declarations',
        line: 3,
        column: 8,
        endLine: 3,
        endColumn: 10,
        message:
          "'jq' is declared but never used. Remove the declaration so the script's stated dependencies match what it runs.",
      },
      {
        // autofix rule: `function fetch {` spans lines 4-6
        ruleId: 'pack/prefer-posix-function-syntax',
        line: 4,
        column: 1,
        endLine: 6,
        endColumn: 2,
        message: 'Declare `fetch` as `fetch() { … }` instead of with the `function` keyword.',
      },
      {
        // wrapper-rule factory: bare `curl` on line 5, inside the function
        ruleId: 'pack/require-retry',
        line: 5,
        column: 3,
        endLine: 5,
        endColumn: 17,
        message: '`curl` must be run through `with-retry`.',
      },
      {
        // ShellSourceCode helpers: `chmod 777 /srv/data` is 19 characters
        ruleId: 'pack/no-world-writable-chmod',
        line: 7,
        column: 1,
        endLine: 7,
        endColumn: 20,
        message: '`chmod 777` makes the path writable by everyone.',
      },
      {
        ruleId: 'sh/no-undeclared-commands',
        line: 7,
        column: 1,
        endLine: 7,
        endColumn: 6,
        message: `'chmod'${UNDECLARED_TAIL}`,
      },
      {
        // reached through `sudo`: `sudo chmod o+w /srv/log` is 23 characters
        ruleId: 'pack/no-world-writable-chmod',
        line: 8,
        column: 1,
        endLine: 8,
        endColumn: 24,
        message: '`chmod o+w` makes the path writable by everyone.',
      },
      {
        ruleId: 'sh/no-undeclared-commands',
        line: 8,
        column: 1,
        endLine: 8,
        endColumn: 5,
        message: `'sudo'${UNDECLARED_TAIL}`,
      },
      {
        // `with-retry --attempts 3 curl …` is wrapped (no require-retry finding) but undeclared
        ruleId: 'sh/no-undeclared-commands',
        line: 9,
        column: 1,
        endLine: 9,
        endColumn: 11,
        message: `'with-retry'${UNDECLARED_TAIL}`,
      },
    ]);
  });

  it('reports nothing on clean.sh', () => {
    const { byFile, status } = runEslint(['scripts/clean.sh']);

    expect(byFile['scripts/clean.sh'].messages).toEqual([]);
    expect(status).toBe(0);
  });

  it('fixes bad.sh: the keyword form becomes name() and the stale declaration line is removed', () => {
    const { byFile } = runEslint(['scripts/bad.sh'], ['--fix-dry-run']);

    expect(byFile['scripts/bad.sh'].output).toBe(
      [
        '#!/usr/bin/env bash',
        '# @dep curl',
        'fetch() {',
        '  curl -fsS "$1"',
        '}',
        'chmod 777 /srv/data',
        'sudo chmod o+w /srv/log',
        'with-retry --attempts 3 curl -fsS https://example.com/ok',
        'fetch https://example.com',
        '',
      ].join('\n'),
    );
  });

  it('reports and fixes after multibyte text without corrupting offsets', () => {
    const reported = runEslint(['scripts/multibyte.sh']).byFile['scripts/multibyte.sh'].messages;
    // `function fetch_ñ { with-retry true; }` is 37 characters, though 38 UTF-8 bytes.
    expect(reported).toEqual([
      {
        ruleId: 'pack/prefer-posix-function-syntax',
        line: 4,
        column: 1,
        endLine: 4,
        endColumn: 38,
        message: 'Declare `fetch_ñ` as `fetch_ñ() { … }` instead of with the `function` keyword.',
      },
    ]);

    const { byFile } = runEslint(['scripts/multibyte.sh'], ['--fix-dry-run']);
    expect(byFile['scripts/multibyte.sh'].messages).toEqual([]);
    expect(byFile['scripts/multibyte.sh'].output).toBe(
      [
        '#!/usr/bin/env bash',
        '# café 🚀 日本語',
        '# @dep with-retry',
        'fetch_ñ() { with-retry true; }',
        'fetch_ñ',
        '',
      ].join('\n'),
    );
  });

  it('reports chmod modes that grant write to others, whatever their digit count or spelling', () => {
    const lines = runEslint(['scripts/modes.sh']).byFile['scripts/modes.sh'].messages.filter(
      (message) => message.ruleId === 'pack/no-world-writable-chmod',
    );

    // Lines 2-7 of fixtures/modes.sh: 0777, 0002, 1777, a=rwx, o=w, ugo=rw.
    // Not reported: 0755, 0644, 0020, a=rx, u+w, go-w, +w (umask-bound) and -R 750.
    expect(lines.map((message) => [message.line, message.message])).toEqual([
      [2, '`chmod 0777` makes the path writable by everyone.'],
      [3, '`chmod 0002` makes the path writable by everyone.'],
      [4, '`chmod 1777` makes the path writable by everyone.'],
      [5, '`chmod a=rwx` makes the path writable by everyone.'],
      [6, '`chmod o=w` makes the path writable by everyone.'],
      [7, '`chmod ugo=rw` makes the path writable by everyone.'],
    ]);
  });
});
