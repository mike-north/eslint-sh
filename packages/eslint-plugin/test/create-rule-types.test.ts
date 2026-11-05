/**
 * Compile-time half of issue #89 criteria 1 and 2: type-checks
 * `./types/create-rule.fixture.ts` with the TypeScript compiler (using this
 * test project's own `tsconfig.json` options) and requires zero diagnostics.
 *
 * The fixture's `@ts-expect-error` lines assert that a definition supplying
 * its own `meta.languages` (or `meta.language`, or `meta.docs.url`) does not
 * compile; any such line that starts compiling surfaces here as TS2578
 * ("Unused '@ts-expect-error' directive"). Its unmarked lines assert that a
 * well-formed rule compiles, is assignable to `RuleDefinition`, and sees
 * `ShellSourceCode` / `ShellNode` without casts.
 *
 * @see https://www.typescriptlang.org/docs/handbook/release-notes/typescript-3-9.html#-ts-expect-error-comments
 */
import { describe, expect, it } from 'vitest';
import { typeFixtureDiagnostics } from './type-fixture.js';

describe('createRule types (criteria 1 and 2)', () => {
  // A full type-check of the fixture's import graph: well over vitest's 5s
  // default timeout on slow CI runners.
  it(
    'rejects author-supplied meta.languages / meta.docs.url and types context.sourceCode as ShellSourceCode',
    { timeout: 60_000 },
    () => {
      expect(typeFixtureDiagnostics('create-rule.fixture.ts')).toEqual([]);
    },
  );
});
