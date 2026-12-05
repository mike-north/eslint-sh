/**
 * The installed-package contract for #217. Handwritten consumers exercise Node,
 * ESLint and TypeScript through actual tarballs, including the quoted export
 * that API Extractor cannot record. Expectations come from the public contract,
 * not from copying the implementation's export list or generated declarations.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { candidateDependencyOverrides } from '../../eslint-plugin/test/candidate/dependencies.js';

/** Both public package names promise the same plugin and helper identities. */
const PACKAGES = ['eslint-sh', '@eslint-sh/eslint-plugin'] as const;
/** Current public runtime helpers; constructors and raw word resolution are type-only/absent. */
const HELPERS = [
  'commentPragma',
  'createDisableJustificationProcessor',
  'createWrapperRule',
  'defineShellRule',
  'getDeclaredCommands',
  'resolveDeclarationConvention',
  'resolveTransparentWrappers',
] as const;
/** Package roots are used only to pack; consumers never resolve workspace sources. */
const workspace = join(dirname(fileURLToPath(import.meta.url)), '../../..');
let scratch: string;
let project: string;

/** Run an installed CLI without a shell, retaining diagnostics on assertion failure. */
function run(binary: string, args: string[], cwd = project) {
  const result = spawnSync(binary, args, { cwd, encoding: 'utf8' });
  if (result.error) throw result.error;
  return { status: result.status, output: result.stdout + result.stderr, stdout: result.stdout };
}

/** pnpm rewrites workspace dependencies before producing the real distributable. */
function pack(folder: string): string {
  const output = execFileSync(
    'pnpm',
    ['pack', '--json', '--pack-destination', scratch, '--config.ignore-scripts=true'],
    { cwd: join(workspace, 'packages', folder), encoding: 'utf8' },
  );
  return (JSON.parse(output.slice(output.indexOf('{'))) as { filename: string }).filename;
}

/** A strict consumer checks values and type-only exports without an ambient escape hatch. */
const TYPE_CONSUMER = `
import sh = require('eslint-sh');
import plugin = require('@eslint-sh/eslint-plugin');
import esm, { commentPragma, getDeclaredCommands, defineShellRule,
  createWrapperRule, resolveDeclarationConvention, resolveTransparentWrappers,
  type ShellSourceCode } from 'eslint-sh';
import esmPlugin, { commentPragma as scopedPragma,
  type ShellSourceCode as ScopedSource } from '@eslint-sh/eslint-plugin';
export const config: object = sh.configs.recommended;
export const other: object = plugin.configs.recommended;
export const oldDefault: object = sh.default.configs.recommended;
export const helpers: [typeof commentPragma, typeof getDeclaredCommands,
  typeof defineShellRule, typeof createWrapperRule, typeof resolveDeclarationConvention,
  typeof resolveTransparentWrappers] = [plugin.commentPragma, sh.getDeclaredCommands,
  sh.defineShellRule, plugin.createWrapperRule, sh.resolveDeclarationConvention,
  plugin.resolveTransparentWrappers];
export const esmConfig: object = esm.configs.recommended;
export const scopedEsmConfig: object = esmPlugin.configs.recommended;
export const scopedHelper: typeof commentPragma = scopedPragma;
export type ScopedSourceAnnotation = ScopedSource;
export type Source = ShellSourceCode;
// @ts-expect-error Preset names are finite, not an untyped dictionary.
sh.configs.imaginary;
// @ts-expect-error Helpers must retain their real call signatures.
plugin.defineShellRule(123);
// @ts-expect-error Source classes are not root runtime constructors.
new sh.ShellSourceCode();
// @ts-expect-error Raw word resolution belongs to sh-analysis; the plugin root does not export it.
plugin.resolveWord;
`;

/** TypeScript modes distinguish resolution rules from require(ESM) support. */
function typecheck(module: string, resolution: string, file = 'consumer.cts') {
  return run(process.execPath, [
    'node_modules/typescript/bin/tsc',
    '--noEmit',
    '--strict',
    '--skipLibCheck',
    'false',
    '--module',
    module,
    '--moduleResolution',
    resolution,
    file,
  ]);
}

describe('plain CommonJS installed contract (#217)', () => {
  beforeAll(() => {
    scratch = mkdtempSync(join(tmpdir(), 'eslint-sh-commonjs-contract-'));
    project = join(scratch, 'consumer');
    mkdirSync(project);
    const plugin = pack('eslint-plugin');
    const umbrella = pack('eslint-sh');
    const tsVersion = (
      JSON.parse(readFileSync(join(workspace, 'package.json'), 'utf8')) as {
        devDependencies: { typescript: string };
      }
    ).devDependencies.typescript;
    // Deliberately omit `type`: .js configs must be discovered as CommonJS.
    writeFileSync(
      join(project, 'package.json'),
      JSON.stringify({
        private: true,
        dependencies: {
          'eslint-sh': `file:${umbrella}`,
          '@eslint-sh/eslint-plugin': `file:${plugin}`,
          eslint: '10.7.0',
          typescript: tsVersion,
          '@types/node': '26.1.1',
        },
      }),
    );
    const policy = readFileSync(join(workspace, 'pnpm-workspace.yaml'), 'utf8');
    writeFileSync(
      join(project, 'pnpm-workspace.yaml'),
      [
        'overrides:',
        `  "@eslint-sh/eslint-plugin": ${JSON.stringify(`file:${plugin}`)}`,
        ...Object.entries(candidateDependencyOverrides()).map(
          ([packageName, target]) => `  ${packageName}: ${JSON.stringify(target)}`,
        ),
        /^minimumReleaseAgeExclude:\n(?: {2}- .*\n)+/m.exec(policy)?.[0] ?? '',
      ].join('\n'),
    );
    execFileSync('pnpm', ['install', '--no-frozen-lockfile'], { cwd: project, encoding: 'utf8' });
    writeFileSync(join(project, 'consumer.cts'), TYPE_CONSUMER);
    writeFileSync(join(project, 'consumer.mts'), TYPE_CONSUMER);
    console.log(`Packed #217 consumer: ${project}`);
  }, 240_000);

  afterAll(() => {
    if (scratch && process.env.COMMONJS_KEEP_PACKED !== '1') {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  describe.each(PACKAGES)('%s', (pkg) => {
    it.each(['js', 'cjs'])(
      'plain require lints through discovered eslint.config.%s (AC1)',
      (ext) => {
        const dir = join(project, pkg.replace(/\W/gu, '_'), ext);
        mkdirSync(dir, { recursive: true });
        writeFileSync(
          join(dir, `eslint.config.${ext}`),
          `
const { defineConfig } = require('eslint/config');
const sh = require(${JSON.stringify(pkg)});
module.exports = defineConfig([{ files: ['*.sh'], extends: [sh.configs.recommended] }]);
`,
        );
        // Independent scripts: one valid script and one unmistakable eval policy violation.
        writeFileSync(join(dir, 'clean.sh'), '#!/usr/bin/env bash\nset -euo pipefail\necho hi\n');
        writeFileSync(
          join(dir, 'eval.sh'),
          '#!/usr/bin/env bash\nset -euo pipefail\neval "echo hi"\n',
        );
        const result = run(
          process.execPath,
          [
            join(project, 'node_modules/eslint/bin/eslint.js'),
            '--format',
            'json',
            'clean.sh',
            'eval.sh',
          ],
          dir,
        );
        expect(result.status, result.output).toBe(1);
        const reports = JSON.parse(result.stdout) as {
          messages: { ruleId: string; message: string }[];
        }[];
        expect(reports.map((r) => r.messages.map((m) => m.ruleId))).toEqual([[], ['sh/no-eval']]);
      },
    );

    it('preserves ESM/CJS identities and exact enumerable/hidden surfaces (AC2, AC3)', () => {
      const result = run(process.execPath, [
        '--input-type=module',
        '-e',
        `
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import sh, { commentPragma, createDisableJustificationProcessor, createWrapperRule, defineShellRule, getDeclaredCommands,
  resolveDeclarationConvention, resolveTransparentWrappers } from ${JSON.stringify(pkg)};
const require = createRequire(import.meta.url);
const cjs = require(${JSON.stringify(pkg)});
const helpers = { commentPragma, createDisableJustificationProcessor, createWrapperRule, defineShellRule, getDeclaredCommands,
  resolveDeclarationConvention, resolveTransparentWrappers };
assert.equal(cjs, sh);
assert.equal(cjs.default, sh);
assert.equal(require('eslint-sh'), require('@eslint-sh/eslint-plugin'));
assert.deepEqual(Object.keys(cjs), ['meta', 'languages', 'rules', 'processors', 'configs']);
assert.deepEqual(Object.getOwnPropertyNames(cjs).sort(),
  ['meta', 'languages', 'rules', 'processors', 'configs', 'default', ...${JSON.stringify(HELPERS)}].sort());
for (const [key, value] of Object.entries({ default: sh, ...helpers })) {
  assert.equal(cjs[key], value);
  assert.deepEqual(Object.getOwnPropertyDescriptor(cjs, key),
    { value, enumerable: false, writable: false, configurable: false });
}
assert.equal(cjs.configs.recommended.plugins.sh, cjs);
assert.equal(cjs.resolveWord, undefined);
assert.equal(cjs.ShellLanguage, undefined);
assert.equal(cjs.ShellSourceCode, undefined);
const serialized = JSON.parse(JSON.stringify({ plugins: { sh: cjs } },
  (key, value) => key === 'configs' ? undefined : value));
assert.deepEqual(Object.keys(serialized.plugins.sh), ['meta', 'languages', 'rules', 'processors']);
`,
      ]);
      expect(result.status, result.output).toBe(0);
    });

    it('README leads with plain require (AC5)', () => {
      const folder = pkg === 'eslint-sh' ? 'eslint-sh' : 'eslint-plugin';
      const readme = readFileSync(join(workspace, 'packages', folder, 'README.md'), 'utf8');
      const section = readme.split(/#{2,3} CommonJS config\n/u)[1]?.split(/\n## /u)[0];
      expect(section).toContain(`const sh = require('${pkg}');`);
    });
  });

  it.each([
    ['node20', 'node16'],
    ['nodenext', 'nodenext'],
  ])(
    'installed CommonJS and ESM types pass %s/%s with strict library checking (AC4)',
    (module, resolution) => {
      for (const file of ['consumer.cts', 'consumer.mts']) {
        const result = typecheck(module, resolution, file);
        expect(result.status, result.output).toBe(0);
      }
    },
    60_000,
  );

  it('module node16 honestly rejects require(ESM), independently of resolution node16 (AC4)', () => {
    const result = typecheck('node16', 'node16');
    expect(result.status).toBe(2);
    expect(result.output).toContain('TS1471');
  }, 60_000);

  it.each(PACKAGES)(
    'removing quoted declaration breaks %s installed plain require (AC4 negative control)',
    (pkg) => {
      const root = join(project, 'node_modules', pkg);
      const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
        types: string;
        exports: { '.': { types: string } };
      };
      expect(manifest.types).toBe(manifest.exports['.'].types);
      // The umbrella's generated external star forwards the scoped entry unchanged.
      // Remove the originating declaration to test both public resolution paths.
      const pluginRoot = join(project, 'node_modules', '@eslint-sh/eslint-plugin');
      const pluginManifest = JSON.parse(readFileSync(join(pluginRoot, 'package.json'), 'utf8')) as {
        types: string;
      };
      const entry = join(pluginRoot, pluginManifest.types);
      const original = readFileSync(entry, 'utf8');
      // Only the handwritten entry is mutated; generated rollups remain intact.
      const lines = original.split('\n');
      expect(lines.some((line) => /export.*['"]module\.exports['"]/u.test(line))).toBe(true);
      const probe = `import sh = require('${pkg}'); export const config: object = sh.configs.recommended;`;
      writeFileSync(join(project, 'mutation.cts'), probe);
      expect(typecheck('nodenext', 'nodenext', 'mutation.cts').status).toBe(0);
      try {
        writeFileSync(
          entry,
          lines.filter((line) => !/export.*['"]module\.exports['"]/u.test(line)).join('\n'),
        );
        const result = typecheck('nodenext', 'nodenext', 'mutation.cts');
        expect(result.status, result.output).toBe(2);
        expect(result.output).toContain("Property 'configs' does not exist");
      } finally {
        writeFileSync(entry, original);
      }
    },
    60_000,
  );
});
