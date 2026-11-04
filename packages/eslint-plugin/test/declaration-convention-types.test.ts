/**
 * Compile-time half of https://github.com/mike-north/eslint-sh/issues/96,
 * criterion 1: `DeclarationConvention` and `DeclaredCommand` are exported from
 * the package entry point with `declaredCommands(sourceCode): DeclaredCommand[]`
 * required, `removeDeclaration(sourceCode, declared, fixer)` optional and
 * returning `Fix | Fix[] | null`, and each declaration carrying `name` and
 * `range`. The assertions live in `./types/declaration-convention.fixture.ts`.
 *
 * Issue #204 extends the same fixture: a `DeclaredCommand` is one of three
 * kinds (script, file, configuration), each demanding its own fields; callers
 * pass the `LintedFile`; and `removeDeclaration` accepts only a script
 * declaration.
 */
import { describe, expect, it } from 'vitest';
import { typeFixtureDiagnostics } from './type-fixture.js';

describe('DeclarationConvention public types (issue #96, criterion 1)', () => {
  // A full type-check of the fixture's import graph is slow on CI runners.
  it(
    'requires declaredCommands, makes removeDeclaration optional, and requires name + range on a declaration',
    { timeout: 60_000 },
    () => {
      expect(typeFixtureDiagnostics('declaration-convention.fixture.ts')).toEqual([]);
    },
  );
});
