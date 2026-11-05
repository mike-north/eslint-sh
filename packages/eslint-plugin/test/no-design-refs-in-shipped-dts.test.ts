/**
 * Packaging-boundary regression test for
 * https://github.com/mike-north/eslint-sh/issues/64, criterion (6): "No
 * `design/*.md` references remain in shipped `.d.ts` (pack verification
 * greps `dist` for `design/`)".
 *
 * `design/*.md` is this repo's internal spec set — it is never shipped
 * (`files` in `package.json` only lists `dist`/`docs`), so a shipped
 * `.d.ts`'s JSDoc that cites `design/ARCHITECTURE.md` etc. points a package
 * consumer at a file they don't have. This runs a real `npm pack --dry-run
 * --json` against both `@eslint-sh/eslint-plugin` and `eslint-sh` (the
 * actual packaging boundary, not a hand-built approximation of `files`),
 * reads every packed `.d.ts` file's real on-disk content (dry-run reports
 * the same file set that would be packed, without writing a tarball), and
 * asserts none of them contain the string `design/`.
 *
 * Before this issue's fix, this test fails: several `.d.ts` files (bundled
 * `dist/eslint-plugin.d.ts` and per-file `dist/language/*.d.ts`) carried
 * JSDoc citing `design/ARCHITECTURE.md`/`design/PACKAGES.md`/
 * `design/MILESTONES.md` — verified manually by running this exact
 * assertion against the pre-fix `dist/` output before rewording the
 * offending JSDoc comments in `src/`.
 *
 * @see ../../eslint-sh/README.md
 * @see https://docs.npmjs.com/cli/v10/commands/npm-pack — `--json` output shape
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pluginPackageDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const shPackageDir = join(pluginPackageDir, '..', 'eslint-sh');

interface NpmPackEntry {
  readonly path: string;
}

interface NpmPackResult {
  readonly files: readonly NpmPackEntry[];
}

/**
 * Runs `npm pack --dry-run --json --ignore-scripts` in `packageDir` and
 * returns the packed `.d.ts` file paths, relative to `packageDir`.
 */
function packedDtsPaths(packageDir: string): string[] {
  const stdout = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: packageDir,
    encoding: 'utf8',
  });

  const jsonStart = stdout.indexOf('[');
  if (jsonStart === -1) {
    throw new Error(`npm pack --json produced no JSON array:\n${stdout}`);
  }

  const parsed = JSON.parse(stdout.slice(jsonStart)) as [NpmPackResult, ...NpmPackResult[]];
  return parsed[0].files.map((file) => file.path).filter((path) => path.endsWith('.d.ts'));
}

describe.each([
  { label: '@eslint-sh/eslint-plugin', packageDir: pluginPackageDir },
  { label: 'eslint-sh', packageDir: shPackageDir },
])(
  "no design/*.md references in $label's shipped .d.ts files (issue #64, criterion 6)",
  ({ packageDir }) => {
    it('packs at least one .d.ts file (sanity check on the extraction itself)', () => {
      expect(packedDtsPaths(packageDir).length).toBeGreaterThan(0);
    }, 60_000);

    it('none of the packed .d.ts files reference design/', () => {
      const dtsPaths = packedDtsPaths(packageDir);
      // `readFileSync` throws (failing the test loudly) if `npm pack --json`
      // reports a path that isn't actually on disk — e.g. a stale build
      // artifact, or a future `npm pack` output-shape change — rather than
      // silently filtering it out of the scan and still passing.
      const offenders = dtsPaths
        .map((path) => join(packageDir, path))
        .filter((absPath) => readFileSync(absPath, 'utf8').includes('design/'));

      expect(offenders).toEqual([]);
    }, 60_000);
  },
);
