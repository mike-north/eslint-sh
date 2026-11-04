/**
 * Issue #185, criterion 1: the pack imports only what `@eslint-sh/eslint-plugin` publicly exports.
 *
 * The pack exists to prove a third party can extend the plugin through public API alone, so an
 * import that reaches into the plugin's internals (a deep path, a `dist/` or `src/` file, a
 * relative path out of this package) would let a gap in the public surface go unnoticed. This test
 * reads every module specifier in `src/` (static imports, re-exports, dynamic imports,
 * `import("…")` types and `require`) and fails on any specifier outside the allowlist.
 *
 * Criterion → test mapping:
 *   - "fails if it imports internals or uses a deep path" → `the pack's own sources` (the real
 *     check) and `forbiddenSpecifiers` (proves each kind of violation is detected).
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

/**
 * The package specifiers a pack module may import: the plugin's three documented entry points,
 * plus `eslint` itself, the pack's peer dependency, for its plugin and config types.
 * `@eslint/core` is deliberately absent: the plugin's `defineShellRule` and rule types are all a
 * rule needs, so a pack never depends on ESLint's internal type package directly.
 */
const PUBLIC_SPECIFIERS: ReadonlySet<string> = new Set([
  '@eslint-sh/eslint-plugin',
  '@eslint-sh/eslint-plugin/syntax',
  '@eslint-sh/eslint-plugin/syntax/analyze',
  'eslint',
]);

/**
 * Whether a relative `specifier`, written in a file inside `fromDir`, resolves to another module
 * under `root`. A path that climbs out of `root` (into workspace sources, say) is not one.
 */
function isModuleWithinRoot(specifier: string, fromDir: string, root: string): boolean {
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) return false;
  const target = resolve(fromDir, specifier);
  return target.startsWith(`${root}${sep}`) && target.endsWith('.js');
}

/**
 * Returns the specifiers that are neither public entry points nor modules of the pack itself
 * (those under `root`, as seen from `fromDir`).
 */
function forbiddenSpecifiers(
  specifiers: readonly string[],
  fromDir: string = srcDir,
  root: string = srcDir,
): string[] {
  return specifiers.filter(
    (specifier) =>
      !PUBLIC_SPECIFIERS.has(specifier) && !isModuleWithinRoot(specifier, fromDir, root),
  );
}

/** Every `.ts` file under `dir`, at any depth, as absolute paths. */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith('.ts') ? [path] : [];
  });
}

/** Each forbidden import under `root` as `<file relative to root>: <specifier>`. */
function violationsUnder(root: string): string[] {
  return sourceFiles(root).flatMap((path) =>
    forbiddenSpecifiers(
      moduleSpecifiers(path, readFileSync(path, 'utf8')),
      dirname(path),
      root,
    ).map((specifier) => `${relative(root, path)}: ${specifier}`),
  );
}

/** Every module specifier a TypeScript source file refers to, however it is spelled. */
function moduleSpecifiers(fileName: string, text: string): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      found.push(node.moduleSpecifier.text);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      if (ts.isStringLiteral(node.argument.literal)) found.push(node.argument.literal.text);
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require')) &&
      node.arguments.length > 0 &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      found.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(fileName, text, ts.ScriptTarget.ES2022, true));
  return found;
}

describe("the pack's own sources", () => {
  const files = sourceFiles(srcDir).map((path) => relative(srcDir, path));

  it('are found', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it('import only public entry points and modules of the pack', () => {
    expect(violationsUnder(srcDir)).toEqual([]);
  });
});

describe('violationsUnder', () => {
  it('catches a forbidden import in a nested file, and accepts nested in-pack imports', () => {
    const root = mkdtempSync(join(tmpdir(), 'example-pack-src-'));
    try {
      mkdirSync(join(root, 'rules', 'deep'), { recursive: true });
      writeFileSync(join(root, 'top.ts'), "import type { X } from '@eslint-sh/eslint-plugin';\n");
      writeFileSync(
        join(root, 'rules', 'ok.ts'),
        "import { top } from '../top.js';\nimport { deep } from './deep/deep.js';\n",
      );
      writeFileSync(
        join(root, 'rules', 'deep', 'bad.ts'),
        "import { r } from '@eslint-sh/eslint-plugin/dist/rules/create-rule.js';\n" +
          "import { w } from '../../../outside.js';\n",
      );

      expect(violationsUnder(root)).toEqual([
        `${join('rules', 'deep', 'bad.ts')}: @eslint-sh/eslint-plugin/dist/rules/create-rule.js`,
        `${join('rules', 'deep', 'bad.ts')}: ../../../outside.js`,
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('forbiddenSpecifiers', () => {
  it.each([
    ['a deep path into the package', '@eslint-sh/eslint-plugin/dist/rules/create-rule.js'],
    ['an undeclared subpath', '@eslint-sh/eslint-plugin/syntax/internal'],
    ['a relative path into workspace sources', '../../../packages/eslint-plugin/src/index.js'],
    ['a path climbing out of the pack', '../dep-lines-convention.js'],
    ["ESLint's internal type package", '@eslint/core'],
    ['sh-ast imported directly', 'sh-ast'],
    ['the umbrella package internals', 'eslint-sh/dist/index.js'],
  ])('rejects %s', (_label, specifier) => {
    expect(forbiddenSpecifiers([specifier])).toEqual([specifier]);
  });

  it('finds imports however they are spelled', () => {
    const source = [
      "import a from '@eslint-sh/eslint-plugin/dist/x.js';",
      "export { b } from '@eslint-sh/eslint-plugin/src/y.js';",
      "const c = await import('@eslint-sh/eslint-plugin/z');",
      "type D = import('@eslint-sh/eslint-plugin/w').W;",
      "const e = require('@eslint-sh/eslint-plugin/v');",
    ].join('\n');

    expect(moduleSpecifiers('x.ts', source)).toEqual([
      '@eslint-sh/eslint-plugin/dist/x.js',
      '@eslint-sh/eslint-plugin/src/y.js',
      '@eslint-sh/eslint-plugin/z',
      '@eslint-sh/eslint-plugin/w',
      '@eslint-sh/eslint-plugin/v',
    ]);
  });

  it('accepts the documented entry points', () => {
    expect(
      forbiddenSpecifiers([
        '@eslint-sh/eslint-plugin',
        '@eslint-sh/eslint-plugin/syntax',
        '@eslint-sh/eslint-plugin/syntax/analyze',
        'eslint',
        './dep-lines-convention.js',
      ]),
    ).toEqual([]);
  });
});
