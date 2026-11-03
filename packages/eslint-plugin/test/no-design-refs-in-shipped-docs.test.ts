/**
 * Packaging-boundary regression test for
 * https://github.com/mike-north/eslint-sh/issues/113, criterion 2: "No
 * shipped file under `packages/eslint-plugin/docs/` refers to `design/`
 * paths".
 *
 * `design/*.md` is this repo's internal spec set and is never shipped
 * (`files` in `package.json` lists only `dist`/`docs`), so a shipped doc or
 * example that cites `design/PACKAGES.md` points a package consumer at a
 * file they don't have. This is the `docs/` counterpart of
 * `no-design-refs-in-shipped-dts.test.ts`: it runs a real
 * `npm pack --dry-run --json` (the actual packaging boundary, not a
 * hand-built approximation of `files`), reads every packed file under
 * `docs/` from disk, and asserts none of them contain the string `design/`.
 *
 * Before the issue's fix this test fails: `docs/custom-rule-tutorial.md`
 * and `docs/examples/no-rm-rf-rule.mjs` both cited "the same static-word
 * contract `design/PACKAGES.md` documents for `resolveWordText`".
 *
 * @see https://docs.npmjs.com/cli/v10/commands/npm-pack — `--json` output shape
 * @see https://docs.npmjs.com/cli/v10/configuring-npm/package-json#files
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pluginPackageDir = join(dirname(fileURLToPath(import.meta.url)), '..');

interface NpmPackEntry {
  readonly path: string;
}

interface NpmPackResult {
  readonly files: readonly NpmPackEntry[];
}

/**
 * The packed `docs/` paths, computed once per module by the first
 * `packedDocsPaths()` call so every test shares a single `npm pack` run.
 */
let packedDocsPathsCache: readonly string[] | undefined;

/**
 * Returns the paths under `docs/` (relative to the package root) that
 * `npm pack --dry-run --json --ignore-scripts` reports for the plugin
 * package. The pack runs at most once per module; later calls reuse it.
 */
function packedDocsPaths(): readonly string[] {
  packedDocsPathsCache ??= runPackForDocsPaths();
  return packedDocsPathsCache;
}

function runPackForDocsPaths(): string[] {
  const stdout = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: pluginPackageDir,
    encoding: 'utf8',
  });

  const jsonStart = stdout.indexOf('[');
  if (jsonStart === -1) {
    throw new Error(`npm pack --json produced no JSON array:\n${stdout}`);
  }

  const parsed = JSON.parse(stdout.slice(jsonStart)) as [NpmPackResult, ...NpmPackResult[]];
  return parsed[0].files.map((file) => file.path).filter((path) => path.startsWith('docs/'));
}

describe("no design/ references in @eslint-sh/eslint-plugin's shipped docs (issue #113, criterion 2)", () => {
  it('packs the custom-rule tutorial and its example rule (sanity check on the extraction itself)', () => {
    expect(packedDocsPaths()).toEqual(
      expect.arrayContaining(['docs/custom-rule-tutorial.md', 'docs/examples/no-rm-rf-rule.mjs']),
    );
  }, 60_000);

  it('none of the packed docs files reference design/', () => {
    // `readFileSync` throws (failing the test loudly) if `npm pack --json`
    // reports a path that isn't on disk, rather than silently skipping it.
    const offenders = packedDocsPaths().filter((path) =>
      readFileSync(join(pluginPackageDir, path), 'utf8').includes('design/'),
    );

    expect(offenders).toEqual([]);
  }, 60_000);
});
