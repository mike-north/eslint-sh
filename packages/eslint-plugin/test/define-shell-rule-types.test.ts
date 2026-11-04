/**
 * Compile-time half of issue #189, criteria 1 and 3: type-checks
 * `./types/define-shell-rule.fixture.ts` with the TypeScript compiler and
 * requires zero diagnostics.
 *
 * The fixture imports only the package entry point. Its unmarked lines assert
 * that a rule written with `defineShellRule` sees `ShellSourceCode` on
 * `context.sourceCode` and `ShellNode`s in its listeners without casts, that
 * its result always declares `meta.languages: ["sh/sh"]`, and that
 * `resolveDeclarationConvention` accepts a rule's own context. Its
 * `@ts-expect-error` lines assert the negative cases: a definition that writes
 * `meta.languages` (or `meta.language`), and a hand-written `ShellRule` whose
 * `meta.languages` is missing or names another language, do not compile.
 */
import { describe, expect, it } from 'vitest';
import { typeFixtureDiagnostics } from './type-fixture.js';

describe('defineShellRule public types (issue #189, criteria 1 and 3)', () => {
  // A full type-check of the fixture's import graph: well over vitest's 5s
  // default timeout on slow CI runners.
  it(
    'types context.sourceCode as ShellSourceCode and rejects a missing or wrong meta.languages',
    { timeout: 60_000 },
    () => {
      expect(typeFixtureDiagnostics('define-shell-rule.fixture.ts')).toEqual([]);
    },
  );
});
