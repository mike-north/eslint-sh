/**
 * Packaged-install test (UAT layer) for criterion 5 of
 * https://github.com/mike-north/eslint-sh/issues/111: a project that follows the quickstart and
 * installs **only** `eslint-sh`, under pnpm's strict layout, can import the plugin root's named
 * exports through `eslint-sh` alone, and the removed syntax subpaths do not resolve. Before the
 * umbrella re-exported the root, imports of the plugin's rule helpers only worked when a package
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
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  assertInstalledRegistryDependencies,
  candidateDependencyOverrides,
  REGISTRY_DEPENDENCY_RANGES,
} from '../../eslint-plugin/test/candidate/dependencies.js';
import {
  readCandidateReceipt,
  resolveCandidatePackage,
  assertCandidatePackage,
} from '../../eslint-plugin/test/candidate/receipt.js';

const umbrellaDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const pluginDir = join(umbrellaDir, '..', 'eslint-plugin');
const workspaceRoot = join(umbrellaDir, '..', '..');

interface PnpmPackResult {
  readonly filename: string;
}

/**
 * The consumer module. It imports exactly what criterion 5 names, through `eslint-sh` only, and
 * exercises the explicitly declared syntax and analysis owners. The undeclared plugin must
 * remain unreachable from the consumer's entry point.
 */
const CONSUMER = `import sh, * as root from 'eslint-sh';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { parseSync, printSync } from 'sh-ast';
import { DEFAULT_TRANSPARENT_WRAPPERS, enumerateCommands, resolveArgv0 } from 'sh-analysis';

const fromUmbrella = createRequire(import.meta.resolve('eslint-sh'));
const fromPlugin = createRequire(fromUmbrella.resolve('@eslint-sh/eslint-plugin'));
const { Linter } = await import(pathToFileURL(fromPlugin.resolve('eslint')).href);
let composition;
const inventory = root.defineShellRule({
  meta: { type: 'problem', schema: [], messages: {} },
  create({ sourceCode }) {
    return {
      File(file) {
        const syntax = sourceCode.getSyntax(file);
        const [site] = enumerateCommands(syntax, { dialect: sourceCode.dialect === 'bats' ? 'bash' : sourceCode.dialect }).commands;
        const [projected] = sourceCode.getCommandInventory().commands;
        composition = {
          originalNode: sourceCode.getViewNode(site.node) === projected.node,
          printedCommand: printSync(site.node),
          assignment: site.argv[1],
          analyzed: resolveArgv0(site, { dialect: site.dialect }).effective,
          projected: projected.resolveInvokedCommand().effective,
        };
      },
    };
  },
});
const diagnostics = new Linter().verify('env PATH=a:~/bin printf hi\\n', {
  files: ['**/*.sh'],
  language: 'sh/sh',
  plugins: { sh, probe: { rules: { inventory } } },
  rules: { 'probe/inventory': 'error' },
}, { filename: 'consumer.sh' });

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
    rootResolveWord: 'resolveWord' in root,
    publicConstructors: ['ShellLanguage', 'ShellSourceCode'].filter(name => name in root),
    printed: printSync(parseSync('echo   hi')),
    wrapperNames: DEFAULT_TRANSPARENT_WRAPPERS.flatMap((wrapper) => wrapper.names),
    composition,
    diagnostics,
    removedSyntax: await importFailure('eslint-sh/syntax'),
    removedAnalysis: await importFailure('eslint-sh/syntax/analyze'),
    directPlugin: await importFailure('@eslint-sh/eslint-plugin'),
  }),
);
`;

/** Packs one workspace package with pnpm into `destination` and returns the tarball path. */
function pnpmPack(packageDir: string, destination: string): string {
  // `ignore-scripts` skips `prepack` (`api-extractor run`): this test exercises runtime
  // resolution, and does not need the API report gate.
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
 * The first `js` fence of a README's "CommonJS config" section: the snippet users are told to
 * save as `eslint.config.js` or `eslint.config.cjs`. It is run exactly as printed, so the docs
 * cannot drift from what the packed packages do. `packageDir` is the package whose README is read.
 */
function readmeCommonJsConfig(packageDir: string): string {
  const readme = readFileSync(join(packageDir, 'README.md'), 'utf8');
  const section = /^#{2,3} CommonJS config\n([\s\S]*?)(?=^## )/m.exec(readme)?.[1] ?? '';
  const snippet = /```js\n([\s\S]*?)\n```/.exec(section)?.[1];
  if (snippet === undefined) {
    throw new Error(`${packageDir}/README.md has no "CommonJS config" js snippet`);
  }
  return `${snippet}\n`;
}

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
 * `eslint.config.<ext>` (the README snippet) and the scripts to lint, so ESLint's own config discovery finds the file
 * exactly as it does for a user. The directory has no `package.json` of its own, so the project's
 * (typeless, hence CommonJS) one governs how `eslint.config.js` is loaded.
 */
function caseDir(project: string, pkg: string, ext: string): string {
  return join(project, 'cases', configSlug(pkg), ext);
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
/** Cold subprocess evidence from the umbrella entry point, when producer receipts are supplied. */
let coldEvidence: Record<string, unknown> | undefined;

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
        dependencies: {
          'eslint-sh': `file:${umbrellaTarball}`,
          ...REGISTRY_DEPENDENCY_RANGES,
        },
      }),
    );
    writeFileSync(
      join(projectDir, 'pnpm-workspace.yaml'),
      [
        'hoist: false',
        'publicHoistPattern: []',
        'overrides:',
        `  '@eslint-sh/eslint-plugin': ${JSON.stringify(`file:${pluginTarball}`)}`,
        ...Object.entries(candidateDependencyOverrides()).map(
          ([name, path]) => `  ${name}: ${JSON.stringify(path)}`,
        ),
        workspaceReleaseAgeExclusions(),
      ].join('\n'),
    );
    writeFileSync(join(projectDir, 'consumer.mjs'), CONSUMER);

    execFileSync('pnpm', ['install', '--no-frozen-lockfile'], {
      cwd: projectDir,
      encoding: 'utf8',
    });
    if (process.env.SH_AST_CANDIDATE_RECEIPT) {
      const fromProject = createRequire(join(projectDir, 'package.json'));
      const publicImporter = fromProject.resolve('eslint-sh');
      const pluginImporter = createRequire(publicImporter).resolve('@eslint-sh/eslint-plugin');
      const syntaxReceipt = readCandidateReceipt(process.env.SH_AST_CANDIDATE_RECEIPT);
      const analysisReceipt = readCandidateReceipt(
        process.env.SH_ANALYSIS_CANDIDATE_RECEIPT,
        'sh-analysis',
      );
      assertCandidatePackage(syntaxReceipt, resolveCandidatePackage(pluginImporter), false);
      assertCandidatePackage(
        analysisReceipt,
        resolveCandidatePackage(pluginImporter, 'sh-analysis'),
        false,
      );
      coldEvidence = JSON.parse(
        execFileSync(
          process.execPath,
          [
            '--experimental-strip-types',
            join(pluginDir, 'test', 'candidate', 'cold-lint.mjs'),
            pluginImporter,
            'installed',
            publicImporter,
          ],
          { cwd: projectDir, env: process.env, encoding: 'utf8', timeout: 30_000 },
        ),
      ) as Record<string, unknown>;
    }
    observed = JSON.parse(
      execFileSync(process.execPath, ['consumer.mjs'], { cwd: projectDir, encoding: 'utf8' }),
    ) as Record<string, unknown>;
  }, 240_000);

  afterAll(() => {
    if (scratchDir) {
      rmSync(scratchDir, { recursive: true, force: true });
    }
  });

  it.skipIf(!process.env.SH_AST_CANDIDATE_RECEIPT)(
    'runs the first real umbrella lint/helper synchronously and prints a stable fix using verified dependency bytes',
    () => {
      expect(coldEvidence).toMatchObject({
        firstLintSynchronous: true,
        firstHelperSynchronous: true,
        analysisSourceCommit: readCandidateReceipt(
          process.env.SH_ANALYSIS_CANDIDATE_RECEIPT,
          'sh-analysis',
        ).sourceCommit,
        printedFix: {
          firstFixSynchronous: true,
          outputReparsed: true,
          stableSecondPass: true,
          originalViewsUnchanged: true,
        },
      });
      console.info(`umbrella candidate receipt: ${JSON.stringify(coldEvidence)}`);
    },
  );

  it('installs the umbrella and explicitly declared syntax/analysis owners under strict layout', () => {
    // pnpm keeps everything else in its virtual store (`.pnpm`), which Node never searches.
    const topLevel = readdirSync(join(projectDir, 'node_modules')).filter(
      (entry) => !entry.startsWith('.'),
    );
    expect(topLevel.sort()).toEqual(['eslint-sh', 'sh-analysis', 'sh-ast']);
  });

  it('keeps constructors and raw resolution off the root while importing actual dependency owners', () => {
    expect(observed).toMatchObject({
      pluginName: '@eslint-sh/eslint-plugin',
      rootResolveWord: false,
      publicConstructors: [],
      // mvdan/sh's printer separates a command's words with single spaces and ends the
      // statement with a newline.
      printed: 'echo hi\n',
    });
    // sh-analysis documents `env` and `sudo` among its default transparent wrappers.
    expect(observed.wrapperNames).toEqual(expect.arrayContaining(['env', 'sudo']));
  });

  it.skipIf(
    process.env.SH_AST_CANDIDATE_RECEIPT !== undefined ||
      process.env.SH_ANALYSIS_CANDIDATE_RECEIPT !== undefined,
  )('uses the published dependency pair to analyze the original packed-plugin node', () => {
    const consumer = join(projectDir, 'consumer.mjs');
    const umbrella = createRequire(consumer).resolve('eslint-sh');
    const plugin = createRequire(umbrella).resolve('@eslint-sh/eslint-plugin');
    assertInstalledRegistryDependencies(consumer, plugin);
    expect(observed).toMatchObject({
      composition: {
        originalNode: true,
        printedCommand: 'env PATH=a:~/bin printf hi',
        assignment: { static: false, reason: 'tilde' },
        analyzed: { static: true, text: 'printf' },
        projected: { static: true, text: 'printf' },
      },
      diagnostics: [],
    });
  });

  it('rejects removed forwarding exports and keeps the undeclared plugin unreachable', () => {
    expect(observed).toMatchObject({
      removedSyntax: 'ERR_PACKAGE_PATH_NOT_EXPORTED',
      removedAnalysis: 'ERR_PACKAGE_PATH_NOT_EXPORTED',
      directPlugin: 'ERR_MODULE_NOT_FOUND',
    });
  });
});

/**
 * Issue #209: a CommonJS project (no `"type": "module"`, the ESLint default) that keeps its
 * `eslint.config.js` must be able to adopt the plugin. Both packages are ESM-only, and use
 * Node’s synchronous require(ESM) support. The READMEs lead with the plugin directly;
 * this suite runs those snippets against packed tarballs.
 */
describe('packaged install: CommonJS flat config (issue #209)', () => {
  const PACKAGES = ['eslint-sh', '@eslint-sh/eslint-plugin'] as const;
  const PACKAGE_DIRS = { 'eslint-sh': umbrellaDir, '@eslint-sh/eslint-plugin': pluginDir };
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
        ...Object.entries(candidateDependencyOverrides()).map(
          ([name, path]) => `  ${name}: ${JSON.stringify(path)}`,
        ),
        workspaceReleaseAgeExclusions(),
      ].join('\n'),
    );
    for (const pkg of PACKAGES) {
      const snippet = readmeCommonJsConfig(PACKAGE_DIRS[pkg]);
      for (const ext of ['js', 'cjs']) {
        const dir = caseDir(cjsProject, pkg, ext);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, `eslint.config.${ext}`), snippet);
        writeFileSync(join(dir, 'no-strict.sh'), NO_STRICT_MODE_SCRIPT);
        writeFileSync(join(dir, 'undeclared.sh'), UNDECLARED_CURL_SCRIPT);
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
      'require(...).configs.recommended works in a discovered eslint.config.%s',
      (ext) => {
        const dir = caseDir(cjsProject, pkg, ext);
        const messages = lintIn(cjsProject, dir, 'no-strict.sh');
        expect(messages.map((m) => m.ruleId)).toEqual(['sh/require-strict-mode']);
      },
    );

    it.each(['js', 'cjs'])(
      'the named export commentPragma is a plain require() property in a discovered eslint.config.%s',
      (ext) => {
        const dir = caseDir(cjsProject, pkg, ext);
        const messages = lintIn(cjsProject, dir, 'undeclared.sh');
        expect(messages.map((m) => m.ruleId)).toEqual(['sh/no-undeclared-commands']);
        expect(messages[0]?.message).toContain('curl');
      },
    );

    it('plain require and .default both expose plugin configs', () => {
      const probe = execFileSync(
        process.execPath,
        [
          '-e',
          `const m = require(${JSON.stringify(pkg)});
           console.log(JSON.stringify({ configs: typeof m.configs, defaultConfigs: typeof m.default.configs }));`,
        ],
        { cwd: cjsProject, encoding: 'utf8' },
      );
      expect(JSON.parse(probe)).toEqual({ configs: 'object', defaultConfigs: 'object' });
    });
  });
});
