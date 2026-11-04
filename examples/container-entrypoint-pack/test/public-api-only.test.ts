/**
 * The pack is written the way an outside author writes one, so its sources may import only what
 * `@eslint-sh/eslint-plugin` documents: its three entry points, `eslint` for config types, and
 * Node built-ins. A deep path (`@eslint-sh/eslint-plugin/dist/…`), a workspace-relative path, or a
 * dependency such as `sh-ast` that the plugin re-exports would let a hole in the public surface go
 * unnoticed, because it would work in this repository and fail in a consumer's.
 *
 * Criterion 3 ("uses only documented public exports"): `the pack's own sources` is the real check;
 * `forbiddenSpecifiers` proves each kind of violation is detected, so the check cannot pass
 * vacuously. The companion check that every imported *name* is documented lives in
 * `tarball.test.ts`, which has the packed documentation to read.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

/** The package specifiers a pack module may import (Node built-ins are allowed separately). */
const PUBLIC_SPECIFIERS: ReadonlySet<string> = new Set([
  '@eslint-sh/eslint-plugin',
  '@eslint-sh/eslint-plugin/syntax',
  '@eslint-sh/eslint-plugin/syntax/analyze',
  'eslint',
]);

/** Every module specifier `source` imports: static, type-only, dynamic and `require`. */
function specifiersOf(source: string): string[] {
  return ts.preProcessFile(source, true, true).importedFiles.map((file) => file.fileName);
}

/** The specifiers that are neither public entry points, Node built-ins, nor files of the pack. */
function forbiddenSpecifiers(specifiers: readonly string[]): string[] {
  return specifiers.filter(
    (specifier) =>
      !PUBLIC_SPECIFIERS.has(specifier) &&
      !specifier.startsWith('node:') &&
      !/^\.\/[\w-]+\.js$/u.test(specifier),
  );
}

describe('the pack imports only documented entry points', () => {
  it("the pack's own sources", () => {
    const files = readdirSync(srcDir).filter((name) => name.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const specifiers = specifiersOf(readFileSync(join(srcDir, file), 'utf8'));
      expect([file, forbiddenSpecifiers(specifiers)]).toEqual([file, []]);
    }
  });

  it('forbiddenSpecifiers detects every kind of reach into internals', () => {
    const source = [
      "import a from '@eslint-sh/eslint-plugin/dist/index.js';",
      "import type { B } from '../../../packages/eslint-plugin/src/index.js';",
      "export * from 'sh-ast';",
      "import c from '@eslint/core';",
      "const d = await import('eslint-sh');",
      "const e = require('sh-ast/analyze');",
      "type F = import('@eslint-sh/eslint-plugin/syntax/internal').F;",
      "import ok from '@eslint-sh/eslint-plugin/syntax/analyze';",
      "import fs from 'node:fs';",
      "import local from './local-file.js';",
    ].join('\n');

    expect(forbiddenSpecifiers(specifiersOf(source))).toEqual([
      '@eslint-sh/eslint-plugin/dist/index.js',
      '../../../packages/eslint-plugin/src/index.js',
      'sh-ast',
      '@eslint/core',
      'eslint-sh',
      'sh-ast/analyze',
      '@eslint-sh/eslint-plugin/syntax/internal',
    ]);
  });
});
