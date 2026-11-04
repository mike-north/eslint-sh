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
 * The plugin tarball is supplied through `overrides`, so the install uses the plugin built from
 * this checkout rather than a published copy, without the project depending on it directly.
 *
 * @see https://pnpm.io/settings#hoist — `hoist: false` keeps undeclared packages unreachable
 * @see https://pnpm.io/settings#publichoistpattern — an empty pattern hoists nothing to the root
 * @see https://pnpm.io/settings#overrides — replacing the transitive plugin with a local tarball
 * @see https://pnpm.io/cli/pack — `--json` output shape and `workspace:` rewriting
 * @see https://nodejs.org/api/packages.html#subpath-exports — how the subpaths resolve
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const umbrellaDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const pluginDir = join(umbrellaDir, '..', 'eslint-plugin');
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
 * The CommonJS flat-config forms the READMEs' "CommonJS config" sections document (the
 * `require(...).default` and named-export `require` shapes), run by the CommonJS consumer tests below. `PLUGIN_PACKAGE` stands for the package the config requires, so one text covers
 * both `eslint-sh` and `@eslint-sh/eslint-plugin`. A package with no `"type": "module"` treats
 * `eslint.config.js` as CommonJS, and `eslint.config.cjs` is CommonJS in any package.
 */
const CJS_RECOMMENDED_CONFIG = `const { defineConfig } = require('eslint/config');
const sh = require('PLUGIN_PACKAGE').default;

module.exports = defineConfig([{ files: ['**/*.sh'], extends: [sh.configs.recommended] }]);
`;

/** Same, plus the named export `commentPragma`, which `require` exposes as a plain property. */
const CJS_NAMED_EXPORT_CONFIG = `const { defineConfig } = require('eslint/config');
const sh = require('PLUGIN_PACKAGE').default;
const { commentPragma } = require('PLUGIN_PACKAGE');

module.exports = defineConfig([
  {
    files: ['**/*.sh'],
    extends: [sh.configs.recommended],
    settings: { sh: { declarationConvention: commentPragma } },
    rules: { 'sh/no-undeclared-commands': 'error' },
  },
]);
`;

/** Lacks strict mode, so `sh/require-strict-mode` from `configs.recommended` must report. */
const NO_STRICT_MODE_SCRIPT = '#!/usr/bin/env bash\necho hi\n';

/** Declares `jq` only, so `sh/no-undeclared-commands` must report `curl` and nothing else. */
const UNDECLARED_CURL_SCRIPT = [
  '#!/usr/bin/env bash',
  '# uses: jq',
  'set -euo pipefail',
  'curl https://example.com | jq .',
  '',
].join('\n');

interface LintMessage {
  readonly ruleId: string | null;
  readonly message: string;
}

/** A package name as a file-name stem; it must not start with `-`, which ESLint reads as a flag. */
function configSlug(packageName: string): string {
  return packageName.replace(/^\W+/, '').replace(/\W+/g, '-');
}

/**
 * Where one CommonJS case lives: its own directory under the project, holding a real
 * `eslint.config.<ext>` and the script to lint, so ESLint's own config discovery finds the file
 * exactly as it does for a user. The directory has no `package.json` of its own, so the project's
 * (typeless, hence CommonJS) one governs how `eslint.config.js` is loaded.
 */
function caseDir(project: string, pkg: string, kind: string, ext: string): string {
  return join(project, 'cases', configSlug(pkg), kind, ext);
}

/**
 * Runs the project's installed ESLint on `script` from inside `dir`, with no `--config`, and
 * returns its messages. Fails with the spawn error or exit signal when ESLint did not run to
 * completion, and with its stderr when it printed no report.
 */
function lintIn(project: string, dir: string, script: string): LintMessage[] {
  const result = spawnSync(
    process.execPath,
    [join(project, 'node_modules', 'eslint', 'bin', 'eslint.js'), '--format', 'json', script],
    { cwd: dir, encoding: 'utf8' },
  );
  if (result.error) {
    throw new Error(`eslint could not be run: ${result.error.message}`);
  }
  if (result.status === null) {
    throw new Error(`eslint was terminated by signal ${String(result.signal)}:\n${result.stderr}`);
  }
  if (result.stdout === '') {
    throw new Error(`eslint produced no report (exit ${String(result.status)}):\n${result.stderr}`);
  }
  const reports = JSON.parse(result.stdout) as { messages: LintMessage[] }[];
  return reports.flatMap((report) => report.messages);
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

/**
 * Issue #209: a CommonJS project (no `"type": "module"`, the ESLint default) that keeps its
 * `eslint.config.js` must be able to adopt the plugin. Both packages are ESM-only, so
 * `require()` returns the module namespace and the plugin object is its `.default`; the READMEs
 * document that form and this suite runs it against the packed tarballs.
 */
describe('packaged install: CommonJS flat config (issue #209)', () => {
  const PACKAGES = ['eslint-sh', '@eslint-sh/eslint-plugin'] as const;
  let cjsScratch: string;
  let cjsProject: string;

  beforeAll(() => {
    cjsScratch = mkdtempSync(join(tmpdir(), 'eslint-sh-cjs-install-'));
    const packsDir = join(cjsScratch, 'packs');
    cjsProject = join(cjsScratch, 'project');
    mkdirSync(packsDir);
    mkdirSync(cjsProject);

    const pluginTarball = pnpmPack(pluginDir, packsDir);
    const umbrellaTarball = pnpmPack(umbrellaDir, packsDir);
    const peerRange = (
      JSON.parse(readFileSync(join(umbrellaDir, 'package.json'), 'utf8')) as {
        peerDependencies: { eslint: string };
      }
    ).peerDependencies.eslint;

    // No `type` field: this is the CommonJS package an existing ESLint user has.
    writeFileSync(
      join(cjsProject, 'package.json'),
      JSON.stringify({
        name: 'eslint-sh-cjs-fixture',
        version: '1.0.0',
        private: true,
        devDependencies: {
          eslint: peerRange,
          'eslint-sh': `file:${umbrellaTarball}`,
          '@eslint-sh/eslint-plugin': `file:${pluginTarball}`,
        },
      }),
    );
    writeFileSync(
      join(cjsProject, 'pnpm-workspace.yaml'),
      [
        'overrides:',
        `  '@eslint-sh/eslint-plugin': ${JSON.stringify(`file:${pluginTarball}`)}`,
        workspaceReleaseAgeExclusions(),
      ].join('\n'),
    );
    for (const pkg of PACKAGES) {
      for (const ext of ['js', 'cjs']) {
        const cases = [
          ['recommended', CJS_RECOMMENDED_CONFIG, 'no-strict.sh', NO_STRICT_MODE_SCRIPT],
          ['named', CJS_NAMED_EXPORT_CONFIG, 'undeclared.sh', UNDECLARED_CURL_SCRIPT],
        ] as const;
        for (const [kind, config, scriptName, script] of cases) {
          const dir = caseDir(cjsProject, pkg, kind, ext);
          mkdirSync(dir, { recursive: true });
          writeFileSync(
            join(dir, `eslint.config.${ext}`),
            config.replaceAll('PLUGIN_PACKAGE', pkg),
          );
          writeFileSync(join(dir, scriptName), script);
        }
      }
    }

    execFileSync('pnpm', ['install', '--no-frozen-lockfile'], {
      cwd: cjsProject,
      encoding: 'utf8',
    });
  }, 240_000);

  afterAll(() => {
    if (cjsScratch) {
      rmSync(cjsScratch, { recursive: true, force: true });
    }
  });

  describe.each(PACKAGES)('%s', (pkg) => {
    it.each(['js', 'cjs'])(
      'require(...).default.configs.recommended works in a discovered eslint.config.%s',
      (ext) => {
        const dir = caseDir(cjsProject, pkg, 'recommended', ext);
        const messages = lintIn(cjsProject, dir, 'no-strict.sh');
        expect(messages.map((m) => m.ruleId)).toEqual(['sh/require-strict-mode']);
      },
    );

    it.each(['js', 'cjs'])(
      'the named export commentPragma is a plain require() property in a discovered eslint.config.%s',
      (ext) => {
        const dir = caseDir(cjsProject, pkg, 'named', ext);
        const messages = lintIn(cjsProject, dir, 'undeclared.sh');
        expect(messages.map((m) => m.ruleId)).toEqual(['sh/no-undeclared-commands']);
        expect(messages[0]?.message).toContain('curl');
      },
    );

    it('require() without .default yields no plugin object, so the documented form is .default', () => {
      const probe = execFileSync(
        process.execPath,
        [
          '-e',
          `const m = require(${JSON.stringify(pkg)});
           console.log(JSON.stringify({ configs: typeof m.configs, defaultConfigs: typeof m.default.configs }));`,
        ],
        { cwd: cjsProject, encoding: 'utf8' },
      );
      expect(JSON.parse(probe)).toEqual({ configs: 'undefined', defaultConfigs: 'object' });
    });
  });
});
