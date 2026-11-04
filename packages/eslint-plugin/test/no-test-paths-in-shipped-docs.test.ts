/**
 * Packaging-boundary regression test for https://github.com/mike-north/eslint-sh/issues/212:
 * no shipped file under `packages/eslint-plugin/docs/` names a repository
 * `test/` path.
 *
 * `files` in `package.json` ships only `dist` and `docs`, so a doc or example
 * that says "`test/foo.test.ts` runs this" points a package consumer at a file
 * they cannot open. Say "this package's test suite" instead.
 *
 * The scan reads every file under `docs/` (all of it is packed), line by
 * line, for a `test/` path segment or a `*.test.ts`/`*.test.mjs` file name.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const docsDir = join(packageDir, 'docs');

/**
 * A `test/` directory reference or a test file name. The lookbehind keeps a
 * name such as `rule-to-test/no-backticks` (a plugin namespace) from matching.
 */
const testPathPattern = /(?<![\w-])test\/\S|\b[\w-]+\.test\.(?:[cm]?[jt]s)\b/;

/**
 * Pages that still name a test file and are being rewritten elsewhere
 * (declaration-convention docs are owned by https://github.com/mike-north/eslint-sh/issues/206).
 * Remove each entry when its page stops naming one; the test below fails if an
 * entry becomes stale.
 */
const pendingPages: readonly string[] = ['declaration-conventions.md'];

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? listFiles(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

/** `docs/`-relative path and 1-based line of each test-path reference in `file`. */
function testPathReferences(file: string): string[] {
  return readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((line, index) =>
      testPathPattern.test(line) ? [`${relative(docsDir, file)}:${String(index + 1)}`] : [],
    );
}

describe('shipped docs name no repository test path (issue #212)', () => {
  const files = listFiles(docsDir);

  it('finds the docs it is meant to scan', () => {
    expect(files.length).toBeGreaterThan(20);
    expect(files.some((file) => file.endsWith('custom-rule-tutorial.md'))).toBe(true);
    expect(files.some((file) => file.endsWith(join('examples', 'no-rm-rf-rule.mjs')))).toBe(true);
  });

  it('flags the kinds of reference it exists to catch', () => {
    expect(testPathPattern.test('`test/selectors-cookbook.test.ts` runs it')).toBe(true);
    expect(testPathPattern.test('see custom-rule-tutorial.test.ts')).toBe(true);
    expect(testPathPattern.test("this package's test suite runs it")).toBe(false);
    expect(testPathPattern.test('- "rule-to-test/no-backticks"')).toBe(false);
  });

  it('no shipped doc or example names a test/ path or a test file', () => {
    const found = files
      .filter((file) => !pendingPages.includes(relative(docsDir, file)))
      .flatMap(testPathReferences);
    expect(found).toEqual([]);
  });

  it('every pending page still names one (otherwise drop it from the list)', () => {
    for (const page of pendingPages) {
      expect(testPathReferences(join(docsDir, page)).length, page).toBeGreaterThan(0);
    }
  });
});
