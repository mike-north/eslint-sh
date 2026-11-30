/** Strict installed consumers use ESLint adapters and their actual syntax/analysis owners. */
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  assertInstalledRegistryDependencies,
  candidateDependencyOverrides,
  REGISTRY_DEPENDENCY_RANGES,
} from './candidate/dependencies.js';

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The consumer: one type-only import from each entry point, each used in a typed position so an
 * unresolved or missing name is a compile error rather than an unused-import no-op. `printSync`
 * and `enumerateCommands` also pin that the value exports are declared, not just the types. The
 * rule at the end (issue #203) reads lint-view node fields by narrowing and passes `node.range` to
 * a fixer method, with no cast, under `strict`.
 */
const CONSUMER_SOURCE = `import sh, { defineShellRule, getDeclaredCommands } from '@eslint-sh/eslint-plugin';
import type { ShellLanguage, ShellSourceCode, ShellLanguageOptions, ShellNode, ShellNodeOf, WordResolution } from '@eslint-sh/eslint-plugin';
import * as root from '@eslint-sh/eslint-plugin';
import { nodePos, printSync, type PrintOptions } from 'sh-ast';
import { enumerateCommands, type CommandSite } from 'sh-analysis';

// The public roots expose instance annotations, never constructor values.
export const language: ShellLanguage = sh.languages.sh;
export function cannotConstruct(source: ShellSourceCode): void {
  // @ts-expect-error -- the constructor is not a public runtime export.
  new root.ShellLanguage();
  // @ts-expect-error -- a typed source instance comes from ESLint.
  new root.ShellSourceCode({ text: '', ast: source.ast });
  // @ts-expect-error -- a type-only root name is not an instanceof operand.
  const isSource = source instanceof root.ShellSourceCode;
}
export const options: ShellLanguageOptions = { dialect: 'bash' };
export const printOptions: PrintOptions = {};
export function nodeType(node: ShellNode): string {
  return node.type;
}
export const print: typeof printSync = printSync;
export function siteCount(sites: readonly CommandSite[]): number {
  return sites.length;
}
export function inspectSyntax(source: ShellSourceCode) {
  const syntax = source.getSyntax(source.ast);
  if (syntax?.Type !== 'File') throw new Error('expected raw File');
  return enumerateCommands(syntax, { dialect: source.dialect === 'bats' ? 'bash' : source.dialect }).commands.map(({ node }) => ({
    view: source.getViewNode(node),
    index: source.getIndexFromSyntaxPos(nodePos(node)),
    printed: printSync(node),
  }));
}

// Issue #203: lint-view nodes are typed without casts, and node.range goes straight into a fixer.
export function commandType(stmt: ShellNodeOf<'Stmt'>): string | undefined {
  return stmt.cmd?.type;
}
export const firstLiteral = defineShellRule({
  meta: { type: 'problem', fixable: 'code', schema: [], messages: { found: 'found' } },
  create(context) {
    const source: ShellSourceCode = context.sourceCode;
    getDeclaredCommands(context);
    return {
      Word(word) {
        const resolution: WordResolution = source.resolveWord(word);
        const text: string | null = source.resolveWordText(word);
      },
      CallExpr(node) {
        if (node.type !== 'CallExpr') return;
        const first = node.args.at(0)?.parts.at(0);
        if (first?.type !== 'Lit') return;
        context.report({
          node,
          messageId: 'found',
          data: { value: first.value },
          fix: (fixer) => fixer.insertTextBeforeRange(node.range, first.value),
        });
      },
    };
  },
});
`;

/** A strict, ESM, `nodenext` project: the resolution mode that follows `exports` conditions. */
const CONSUMER_TSCONFIG = {
  compilerOptions: {
    target: 'ES2022',
    module: 'nodenext',
    moduleResolution: 'nodenext',
    strict: true,
    noEmit: true,
    skipLibCheck: false,
    types: [],
  },
  files: ['consumer.ts'],
};

/** Each public entry point and the rollup declaration its `exports` `types` condition must reach. */
const ENTRY_POINT_ROLLUPS = [
  { entry: '@eslint-sh/eslint-plugin', rollup: 'eslint-plugin.d.ts' },
] as const;

let projectDir: string;
/** Private directory for the tarball, so concurrently running test files never share a `.tgz` path. */
let packDir: string;

/**
 * Runs the workspace's pinned compiler with the installed project as cwd, so module resolution
 * sees only that project's `node_modules` (the packed tarball), never workspace sources.
 */
function runTsc(extraArgs: readonly string[]): { output: string; status: number | null } {
  const tsc = createRequire(join(packageDir, 'package.json')).resolve('typescript/bin/tsc');
  const result = spawnSync(
    process.execPath,
    [tsc, '--noEmit', '-p', 'tsconfig.json', ...extraArgs],
    {
      cwd: projectDir,
      encoding: 'utf8',
    },
  );
  // A launch failure leaves `status` null and the cause only on `error`; surface it directly.
  if (result.error) {
    throw new Error(`failed to launch tsc: ${result.error.message}`, { cause: result.error });
  }
  return { output: `${result.stdout}${result.stderr}`, status: result.status };
}

/**
 * Paths of every file the program loaded, from `--explainFiles`. That output lists each file on an
 * unindented line followed by indented lines giving the reason it was included.
 */
function loadedFiles(explainFilesOutput: string): string[] {
  return explainFilesOutput
    .split('\n')
    .filter((line) => line.length > 0 && !/^\s/.test(line))
    .map((line) => line.replaceAll('\\', '/'));
}

describe('the packed tarball type-checks for a TypeScript consumer (issue #163)', () => {
  beforeAll(() => {
    packDir = mkdtempSync(join(tmpdir(), 'eslint-sh-packed-types-tarball-'));
    const stdout = execFileSync(
      'npm',
      ['pack', '--json', '--ignore-scripts', '--pack-destination', packDir],
      {
        cwd: packageDir,
        encoding: 'utf8',
      },
    );
    const jsonStart = stdout.indexOf('[');
    if (jsonStart === -1) {
      throw new Error(`npm pack --json produced no JSON array:\n${stdout}`);
    }
    const [packed] = JSON.parse(stdout.slice(jsonStart)) as [{ filename: string }];
    const tarballAbsPath = join(packDir, packed.filename);

    const dependencyOverrides = candidateDependencyOverrides();
    projectDir = mkdtempSync(join(tmpdir(), 'eslint-sh-packed-types-'));
    writeFileSync(
      join(projectDir, 'package.json'),
      JSON.stringify({
        name: 'packed-types-consumer',
        version: '1.0.0',
        private: true,
        type: 'module',
        dependencies: { ...REGISTRY_DEPENDENCY_RANGES, ...dependencyOverrides },
        overrides: dependencyOverrides,
      }),
    );
    execFileSync('npm', ['install', '--no-audit', '--no-fund', 'eslint@^10', tarballAbsPath], {
      cwd: projectDir,
      encoding: 'utf8',
    });
    writeFileSync(join(projectDir, 'consumer.ts'), CONSUMER_SOURCE);
    writeFileSync(join(projectDir, 'tsconfig.json'), JSON.stringify(CONSUMER_TSCONFIG));
  }, 180_000);

  afterAll(() => {
    if (packDir) {
      rmSync(packDir, { recursive: true, force: true });
    }
    if (projectDir) {
      rmSync(projectDir, { recursive: true, force: true });
    }
  });

  it('compiles a consumer of ESLint, raw syntax and independent analysis declarations with tsc --noEmit', () => {
    const result = runTsc([]);

    expect(result.output).toBe('');
    expect(result.status).toBe(0);
  }, 120_000);

  it.skipIf(
    process.env.SH_AST_CANDIDATE_RECEIPT !== undefined ||
      process.env.SH_ANALYSIS_CANDIDATE_RECEIPT !== undefined,
  )(
    'resolves the published parser and analyzer from both the consumer and the packed plugin',
    () => {
      const consumer = join(projectDir, 'consumer.ts');
      const plugin = createRequire(consumer).resolve('@eslint-sh/eslint-plugin');
      assertInstalledRegistryDependencies(consumer, plugin);
    },
  );

  it.each(ENTRY_POINT_ROLLUPS)(
    'resolves $entry to the published rollup $rollup, not a sibling tsc-emitted declaration',
    ({ rollup }) => {
      const result = runTsc(['--explainFiles']);
      const files = loadedFiles(result.output);

      expect(files).toContain(`node_modules/@eslint-sh/eslint-plugin/dist/${rollup}`);
    },
    120_000,
  );
});
