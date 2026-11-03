/**
 * The `@eslint-sh/eslint-plugin/syntax` and `@eslint-sh/eslint-plugin/syntax/analyze` entry
 * points (https://github.com/mike-north/eslint-sh/issues/111): pure re-exports of `sh-ast` and
 * `sh-ast/analyze`, taken from the plugin's own dependency instance, while the package root keeps
 * only its view-aware surface.
 *
 * Criterion → test mapping:
 *   - criterion 1 (subpaths + `exports` entries) → `describe('criterion 1: …')`
 *   - criterion 3 (surface drift gate) → `describe('criterion 3: …')`, at runtime (every value,
 *     by identity) and at the type level (every exported name, values and types alike)
 *   - criterion 4 (root unchanged) → `describe('criterion 4: …')`
 *   - criterion 2 (same instance from the packed tarball) lives in
 *     `packaged-install-smoke.test.ts`, which installs the real tarball.
 *
 * @see https://nodejs.org/api/packages.html#subpath-exports — the `exports` subpath map
 * @see https://nodejs.org/api/packages.html#conditional-exports — `types` / `default` conditions
 * @see https://github.com/mike-north/sh-ast/blob/main/packages/sh-ast/package.json — the
 *   `.` and `./analyze` entry points being mirrored
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as shAst from 'sh-ast';
import * as shAstAnalyze from 'sh-ast/analyze';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';
import * as root from '../src/index.js';
import * as syntaxAnalyzeSubpath from '../src/syntax/analyze.js';
import * as syntaxSubpath from '../src/syntax/index.js';

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Every runtime name a module namespace exposes, sorted so failures list cleanly. */
function runtimeNames(namespace: object): string[] {
  return Object.keys(namespace).sort();
}

/** Names `upstream` exports at runtime that `subpath` does not export as the very same value. */
function missingOrDifferent(upstream: object, subpath: object): string[] {
  const subpathRecord = subpath as Record<string, unknown>;
  return Object.entries(upstream)
    .filter(([name, value]) => !(name in subpathRecord) || subpathRecord[name] !== value)
    .map(([name]) => name)
    .sort();
}

describe('criterion 1: the syntax subpaths are declared in package.json exports', () => {
  const manifest = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')) as {
    exports: Record<string, unknown>;
  };

  it('declares ./syntax with types and default conditions', () => {
    expect(manifest.exports['./syntax']).toEqual({
      types: './dist/eslint-plugin-syntax.d.ts',
      default: './dist/syntax/index.js',
    });
  });

  it('declares ./syntax/analyze with types and default conditions', () => {
    expect(manifest.exports['./syntax/analyze']).toEqual({
      types: './dist/eslint-plugin-syntax-analyze.d.ts',
      default: './dist/syntax/analyze.js',
    });
  });

  it('resolves the built subpaths through the exports map to the same values as the sources', async () => {
    // Node's own resolver (a package self-reference) rather than a relative path, so a wrong
    // `exports` target fails here even before the packaged-install test.
    const require = createRequire(join(packageDir, 'package.json'));
    const builtSyntax = (await import(
      pathToFileURL(require.resolve('@eslint-sh/eslint-plugin/syntax')).href
    )) as Record<string, unknown>;
    const builtAnalyze = (await import(
      pathToFileURL(require.resolve('@eslint-sh/eslint-plugin/syntax/analyze')).href
    )) as Record<string, unknown>;

    expect(builtSyntax.printSync).toBe(shAst.printSync);
    expect(builtSyntax.walk).toBe(shAst.walk);
    expect(builtAnalyze.enumerateCommands).toBe(shAstAnalyze.enumerateCommands);
    expect(builtAnalyze.DEFAULT_TRANSPARENT_WRAPPERS).toBe(
      shAstAnalyze.DEFAULT_TRANSPARENT_WRAPPERS,
    );
  });
});

describe('criterion 3: surface drift gate (runtime)', () => {
  it('exposes every runtime export of sh-ast from ./syntax, as the identical value', () => {
    expect(missingOrDifferent(shAst, syntaxSubpath)).toEqual([]);
  });

  it('exposes every runtime export of sh-ast/analyze from ./syntax/analyze, as the identical value', () => {
    expect(missingOrDifferent(shAstAnalyze, syntaxAnalyzeSubpath)).toEqual([]);
  });

  it('adds nothing of its own: each subpath is exactly its upstream entry point', () => {
    expect(runtimeNames(syntaxSubpath)).toEqual(runtimeNames(shAst));
    expect(runtimeNames(syntaxAnalyzeSubpath)).toEqual(runtimeNames(shAstAnalyze));
  });

  it('includes the faithful-syntax operations the issue names', () => {
    // Issue #111's problem statement lists what a custom rule editing faithful syntax needs.
    expect(syntaxSubpath).toHaveProperty('walk', expect.any(Function));
    expect(syntaxSubpath).toHaveProperty('printSync', expect.any(Function));
    expect(syntaxAnalyzeSubpath).toHaveProperty('enumerateCommands', expect.any(Function));
    expect(syntaxAnalyzeSubpath).toHaveProperty('resolveArgv0', expect.any(Function));
    expect(syntaxAnalyzeSubpath).toHaveProperty('DEFAULT_TRANSPARENT_WRAPPERS');
  });
});

/**
 * A type-checked program over the package's own entry-point sources, used to read each module's
 * export table — values and types alike, which a runtime namespace cannot show.
 */
function entryPointProgram() {
  const sources = {
    root: join(packageDir, 'src', 'index.ts'),
    syntax: join(packageDir, 'src', 'syntax', 'index.ts'),
    analyze: join(packageDir, 'src', 'syntax', 'analyze.ts'),
  };
  const read = ts.readConfigFile(join(packageDir, 'tsconfig.json'), (path) =>
    ts.sys.readFile(path),
  );
  const options = ts.parseJsonConfigFileContent(read.config, ts.sys, packageDir).options;
  const program = ts.createProgram(Object.values(sources), { ...options, noEmit: true });
  const checker = program.getTypeChecker();

  /** The module symbol for one of the package's own source files. */
  function moduleOf(path: string): ts.Symbol {
    const sourceFile = program.getSourceFile(path);
    const symbol = sourceFile && checker.getSymbolAtLocation(sourceFile);
    if (!symbol) {
      throw new Error(`no module symbol for ${path}`);
    }
    return symbol;
  }

  /** The module symbol of the `export * from '<specifier>'` target inside `path`. */
  function reExportedModuleOf(path: string): ts.Symbol {
    const sourceFile = program.getSourceFile(path);
    const declaration = sourceFile?.statements.find(ts.isExportDeclaration);
    const specifier = declaration?.moduleSpecifier;
    const symbol = specifier && checker.getSymbolAtLocation(specifier);
    if (!symbol) {
      throw new Error(`no re-exported module in ${path}`);
    }
    return symbol;
  }

  const exportNames = (module: ts.Symbol): string[] =>
    checker
      .getExportsOfModule(module)
      .map((symbol) => symbol.name)
      .sort();

  /** Root exports whose declaration lives in the installed `sh-ast` package. */
  const rootNamesDeclaredInShAst = (): string[] =>
    checker
      .getExportsOfModule(moduleOf(sources.root))
      .filter((symbol) => {
        const target =
          symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
        return (target.declarations ?? []).some((declaration) =>
          /[\\/]sh-ast[\\/]/.test(declaration.getSourceFile().fileName),
        );
      })
      .map((symbol) => symbol.name)
      .sort();

  return { sources, moduleOf, reExportedModuleOf, exportNames, rootNamesDeclaredInShAst };
}

describe('criterion 3: surface drift gate (types)', () => {
  let program: ReturnType<typeof entryPointProgram>;
  // Building a type-checked program over the entry points' import graph takes well over
  // vitest's 5s default timeout on slow CI runners.
  beforeAll(() => {
    program = entryPointProgram();
  }, 60_000);

  it('exports every name of sh-ast (values and types) from ./syntax', () => {
    const upstream = program.exportNames(program.reExportedModuleOf(program.sources.syntax));
    // Sanity: the upstream table really is sh-ast's, including type-only record names.
    expect(upstream).toEqual(expect.arrayContaining(['Node', 'Word', 'CallExpr', 'GoString']));
    expect(program.exportNames(program.moduleOf(program.sources.syntax))).toEqual(upstream);
  });

  it('exports every name of sh-ast/analyze (values and types) from ./syntax/analyze', () => {
    const upstream = program.exportNames(program.reExportedModuleOf(program.sources.analyze));
    expect(upstream).toEqual(expect.arrayContaining(['WrapperSpec', 'enumerateCommands']));
    expect(program.exportNames(program.moduleOf(program.sources.analyze))).toEqual(upstream);
  });

  it('criterion 4: adds no sh-ast names to the package root beyond its existing view-support types', () => {
    // The root may carry `sh-ast/analyze` types only where its own helpers accept or return them;
    // the full faithful surface belongs on the subpaths. Each entry names the root API it serves.
    const preexisting = [
      'Argv0Resolution', // ShellSourceCode.resolveInvokedCommand's result
      'CommandContext', // ShellCommandSite.context
      'ResolveArgv0Options', // ShellSourceCode.resolveInvokedCommand's options
      'WordResolution', // resolveWord's result
      'WrapperSpec', // createWrapperRule's WrapperRuleConfig.wrapper
    ];
    for (const name of program.rootNamesDeclaredInShAst()) {
      expect(preexisting).toContain(name);
    }
  });
});

describe('criterion 4: the package root keeps its view-aware surface', () => {
  it('keeps the view-aware resolveWord, distinct from the raw sh-ast/analyze resolveWord', () => {
    expect(root.resolveWord).toEqual(expect.any(Function));
    expect(root.resolveWord).not.toBe(shAstAnalyze.resolveWord);
    expect(syntaxAnalyzeSubpath.resolveWord).toBe(shAstAnalyze.resolveWord);
  });

  it('re-exports no sh-ast runtime value from the root', () => {
    const upstreamValues = new Set<unknown>([
      ...Object.values(shAst),
      ...Object.values(shAstAnalyze),
    ]);
    const leaked = Object.entries(root)
      .filter(([, value]) => upstreamValues.has(value))
      .map(([name]) => name);
    expect(leaked).toEqual([]);
  });

  it('does not expose faithful-syntax operations on the root', () => {
    for (const name of ['walk', 'printSync', 'parseSync', 'enumerateCommands', 'resolveArgv0']) {
      expect(root).not.toHaveProperty(name);
    }
  });
});
