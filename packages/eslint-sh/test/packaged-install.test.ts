/**
 * Packaged-install test (UAT layer) for criterion 5 of
 * https://github.com/mike-north/eslint-sh/issues/111: a project that follows the quickstart and
 * installs **only** `eslint-sh`, under pnpm's strict layout, can import the plugin root's named
 * exports and both syntax subpaths through `eslint-sh` alone. Before the umbrella re-exported
 * them, `import { resolveWord } from '@eslint-sh/eslint-plugin'` only worked when a package
 * manager happened to hoist the plugin, which pnpm does not.
 *
 * This is a real pipeline: `pnpm pack` both packages (which rewrites the umbrella's
 * `workspace:*` dependency to the plugin's version), `pnpm install` the umbrella tarball into a
 * fresh project with hoisting disabled, then run a consumer module in that project with Node.
 * The plugin tarball, and that of `@eslint-sh/ast-services`, which the plugin depends on, are
 * supplied through `overrides`, so the install uses the packages built from this checkout rather
 * than published copies, without the project depending on them directly.
 *
 * @see https://pnpm.io/settings#hoist — `hoist: false` keeps undeclared packages unreachable
 * @see https://pnpm.io/settings#publichoistpattern — an empty pattern hoists nothing to the root
 * @see https://pnpm.io/settings#overrides — replacing the transitive plugin with a local tarball
 * @see https://pnpm.io/cli/pack — `--json` output shape and `workspace:` rewriting
 * @see https://nodejs.org/api/packages.html#subpath-exports — how the subpaths resolve
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const umbrellaDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const pluginDir = join(umbrellaDir, '..', 'eslint-plugin');
const astServicesDir = join(umbrellaDir, '..', 'ast-services');
const workspaceRoot = join(umbrellaDir, '..', '..');

interface PnpmPackResult {
  readonly filename: string;
}

/**
 * The consumer module. It imports exactly what criterion 5 names, through `eslint-sh` only, and
 * reports what it sees. It also tries to import `sh-ast` and `@eslint-sh/eslint-plugin`
 * directly, which must fail: that proves the layout really is strict, so the successful imports
 * are not riding on hoisting.
 */
const CONSUMER = `import sh, { resolveWord } from 'eslint-sh';
import { parseSync, printSync } from 'eslint-sh/syntax';
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'eslint-sh/syntax/analyze';

async function importFailure(specifier) {
  try {
    await import(specifier);
    return 'resolved';
  } catch (error) {
    return error.code;
  }
}

console.log(
  JSON.stringify({
    pluginName: sh.meta.name,
    resolveWord: typeof resolveWord,
    printed: printSync(parseSync('echo   hi')),
    wrapperNames: DEFAULT_TRANSPARENT_WRAPPERS.flatMap((wrapper) => wrapper.names),
    directShAst: await importFailure('sh-ast'),
    directPlugin: await importFailure('@eslint-sh/eslint-plugin'),
  }),
);
`;

/** Packs one workspace package with pnpm into `destination` and returns the tarball path. */
function pnpmPack(packageDir: string, destination: string): string {
  // `ignore-scripts` skips `prepack` (`api-extractor run`): this test exercises runtime
  // resolution, and regenerating the declaration rollups here could race other packages' tests.
  const stdout = execFileSync(
    'pnpm',
    ['pack', '--json', '--pack-destination', destination, '--config.ignore-scripts=true'],
    { cwd: packageDir, encoding: 'utf8' },
  );
  const jsonStart = stdout.indexOf('{');
  if (jsonStart === -1) {
    throw new Error(`pnpm pack --json produced no JSON object:\n${stdout}`);
  }
  return (JSON.parse(stdout.slice(jsonStart)) as PnpmPackResult).filename;
}

/**
 * The repository's own `minimumReleaseAgeExclude` block, so the throwaway install applies the
 * same release-age policy as this workspace rather than weakening it.
 */
function workspaceReleaseAgeExclusions(): string {
  const workspace = readFileSync(join(workspaceRoot, 'pnpm-workspace.yaml'), 'utf8');
  return /^minimumReleaseAgeExclude:\n(?: {2}- .*\n)+/m.exec(workspace)?.[0] ?? '';
}

let scratchDir: string;
let projectDir: string;
/** What the consumer module reported from inside the installed project. */
let observed: Record<string, unknown>;

describe('packaged install: only eslint-sh, under pnpm strict layout (issue #111, criterion 5)', () => {
  beforeAll(() => {
    scratchDir = mkdtempSync(join(tmpdir(), 'eslint-sh-umbrella-install-'));
    const packsDir = join(scratchDir, 'packs');
    projectDir = join(scratchDir, 'project');
    mkdirSync(packsDir);
    mkdirSync(projectDir);

    const pluginTarball = pnpmPack(pluginDir, packsDir);
    const umbrellaTarball = pnpmPack(umbrellaDir, packsDir);
    const astServicesTarball = pnpmPack(astServicesDir, packsDir);

    writeFileSync(
      join(projectDir, 'package.json'),
      JSON.stringify({
        name: 'eslint-sh-umbrella-fixture',
        version: '1.0.0',
        private: true,
        type: 'module',
        dependencies: { 'eslint-sh': `file:${umbrellaTarball}` },
      }),
    );
    writeFileSync(
      join(projectDir, 'pnpm-workspace.yaml'),
      [
        'hoist: false',
        'publicHoistPattern: []',
        'overrides:',
        `  '@eslint-sh/eslint-plugin': ${JSON.stringify(`file:${pluginTarball}`)}`,
        `  '@eslint-sh/ast-services': ${JSON.stringify(`file:${astServicesTarball}`)}`,
        workspaceReleaseAgeExclusions(),
      ].join('\n'),
    );
    writeFileSync(join(projectDir, 'consumer.mjs'), CONSUMER);

    execFileSync('pnpm', ['install', '--no-frozen-lockfile'], {
      cwd: projectDir,
      encoding: 'utf8',
    });
    observed = JSON.parse(
      execFileSync(process.execPath, ['consumer.mjs'], { cwd: projectDir, encoding: 'utf8' }),
    ) as Record<string, unknown>;
  }, 240_000);

  afterAll(() => {
    if (scratchDir) {
      rmSync(scratchDir, { recursive: true, force: true });
    }
  });

  it('installs eslint-sh as the only package reachable from the project root', () => {
    // pnpm keeps everything else in its virtual store (`.pnpm`), which Node never searches.
    const topLevel = readdirSync(join(projectDir, 'node_modules')).filter(
      (entry) => !entry.startsWith('.'),
    );
    expect(topLevel).toEqual(['eslint-sh']);
  });

  it('imports resolveWord, eslint-sh/syntax printSync and eslint-sh/syntax/analyze DEFAULT_TRANSPARENT_WRAPPERS', () => {
    expect(observed).toMatchObject({
      pluginName: '@eslint-sh/eslint-plugin',
      resolveWord: 'function',
      // mvdan/sh's printer separates a command's words with single spaces and ends the
      // statement with a newline.
      printed: 'echo hi\n',
    });
    // sh-ast documents `env` and `sudo` among its default transparent wrappers.
    expect(observed.wrapperNames).toEqual(expect.arrayContaining(['env', 'sudo']));
  });

  it('cannot import sh-ast or the plugin directly, so the imports above do not rely on hoisting', () => {
    expect(observed).toMatchObject({
      directShAst: 'ERR_MODULE_NOT_FOUND',
      directPlugin: 'ERR_MODULE_NOT_FOUND',
    });
  });
});
