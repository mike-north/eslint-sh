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
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

/**
 * The package specifiers a pack module may import: the plugin's three documented entry points,
 * plus `@eslint/core` (ESLint's own rule types, which the plugin's declarations also use).
 */
const PUBLIC_SPECIFIERS: ReadonlySet<string> = new Set([
  '@eslint-sh/eslint-plugin',
  '@eslint-sh/eslint-plugin/syntax',
  '@eslint-sh/eslint-plugin/syntax/analyze',
  '@eslint/core',
]);

/** A specifier that is a sibling module of the pack itself (`./rule-types.js`). */
function isSiblingModule(specifier: string): boolean {
  return /^\.\/[\w-]+\.js$/u.test(specifier);
}

/** Returns the specifiers in `specifiers` that are neither public entry points nor siblings. */
function forbiddenSpecifiers(specifiers: readonly string[]): string[] {
  return specifiers.filter(
    (specifier) => !PUBLIC_SPECIFIERS.has(specifier) && !isSiblingModule(specifier),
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
  const files = readdirSync(srcDir).filter((name) => name.endsWith('.ts'));

  it('are found', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files)('%s imports only public entry points and sibling modules', (name) => {
    const path = join(srcDir, name);
    const specifiers = moduleSpecifiers(relative(srcDir, path), readFileSync(path, 'utf8'));

    expect(forbiddenSpecifiers(specifiers)).toEqual([]);
  });
});

describe('forbiddenSpecifiers', () => {
  it.each([
    ['a deep path into the package', '@eslint-sh/eslint-plugin/dist/rules/create-rule.js'],
    ['an undeclared subpath', '@eslint-sh/eslint-plugin/syntax/internal'],
    ['a relative path into workspace sources', '../../../packages/eslint-plugin/src/index.js'],
    ['a parent-directory sibling', '../src/rule-types.js'],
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
        '@eslint/core',
        './rule-types.js',
      ]),
    ).toEqual([]);
  });
});
