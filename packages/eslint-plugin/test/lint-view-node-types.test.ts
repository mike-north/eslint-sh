/**
 * Compile-time half of issue #203, criteria 1 to 3: type-checks
 * `./types/lint-view-nodes.fixture.ts` with the TypeScript compiler and
 * requires zero diagnostics.
 *
 * The fixture's unmarked lines assert that narrowing a `ShellNode` by `type`
 * gives that node's fields, that child fields are typed nodes, that optional
 * fields are optional and collections are not, that `range`/`loc` are
 * present, that `node.range` is accepted by every `fixer` method taking a
 * range, and that no field degrades to `any`. Its `@ts-expect-error` lines
 * assert the negative cases: a wrong field access, an upstream-spelled or
 * position field, and an `unknown` used as a node do not compile.
 */
import { describe, expect, it } from 'vitest';
import { typeFixtureDiagnostics } from './type-fixture.js';

describe('lint-view node types (issue #203, criteria 1 to 3)', () => {
  // A full type-check of the fixture's import graph: well over vitest's 5s
  // default timeout on slow CI runners.
  it(
    'narrows by type, rejects wrong field access, and accepts node.range in every fixer method',
    { timeout: 60_000 },
    () => {
      expect(typeFixtureDiagnostics('lint-view-nodes.fixture.ts')).toEqual([]);
    },
  );
});
