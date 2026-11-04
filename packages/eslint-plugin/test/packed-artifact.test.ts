/**
 * Packaging-boundary regression test for
 * https://github.com/mike-north/eslint-sh/issues/37's shipped-package
 * reachability criterion: the custom-rule tutorial, the selector cookbook,
 * and both of the tutorial's example files must actually be present in the
 * real npm tarball, not merely in the source tree.
 *
 * This spawns a real `npm pack --dry-run --json` against
 * `packages/eslint-plugin` (the packaging boundary — a UAT/integration
 * check by nature, since it exercises the actual `npm` packing pipeline
 * and `package.json`'s `files` field, not a hand-built approximation of
 * either) and asserts the packed file list contains all four targets.
 * Removing `"docs"` from `package.json#files` (or any of the four files)
 * fails this test — verified manually before landing this test by
 * temporarily removing `"docs"` from `files` and confirming the assertions
 * fail, then restoring it.
 *
 * `--ignore-scripts` skips this package's `prepack` (`api-extractor run`):
 * the packed *file list* doesn't depend on regenerating `dist/*.d.ts`, and
 * skipping it keeps `npm pack`'s stdout limited to the JSON payload this
 * test parses (api-extractor's own banner output otherwise precedes it).
 *
 * @see ../docs/custom-rule-tutorial.md
 * @see ../docs/selectors.md
 * @see ../docs/examples/no-rm-rf-rule.mjs
 * @see ../docs/examples/eslint.config.mjs
 * @see https://docs.npmjs.com/cli/v10/commands/npm-pack — `--json` output shape
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..');

interface NpmPackEntry {
  readonly path: string;
}

interface NpmPackResult {
  readonly files: readonly NpmPackEntry[];
}

/**
 * Runs `npm pack --dry-run --json --ignore-scripts` in `packageDir` and
 * returns the packed file paths. `npm pack --json`'s stdout is documented
 * to be the JSON array itself, but this locates the first `[` defensively
 * in case anything (a shell init script, an npm notice) precedes it.
 */
function readPackedPaths(): string[] {
  const stdout = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: packageDir,
    encoding: 'utf8',
  });

  const jsonStart = stdout.indexOf('[');
  if (jsonStart === -1) {
    throw new Error(`npm pack --json produced no JSON array:\n${stdout}`);
  }

  const parsed = JSON.parse(stdout.slice(jsonStart)) as [NpmPackResult, ...NpmPackResult[]];
  return parsed[0].files.map((file) => file.path);
}

describe('the real npm tarball ships the custom-rule tutorial (criterion 4, packaging boundary)', () => {
  it('packs docs/custom-rule-tutorial.md, docs/selectors.md, and every tutorial example file', () => {
    const packedPaths = readPackedPaths();

    expect(packedPaths).toContain('docs/custom-rule-tutorial.md');
    expect(packedPaths).toContain('docs/selectors.md');
    expect(packedPaths).toContain('docs/examples/no-rm-rf-rule.mjs');
    expect(packedPaths).toContain('docs/examples/eslint.config.mjs');
    expect(packedPaths).toContain('docs/examples/no-curl-in-functions-rule.mjs');
  }, 60_000);
});

describe('the real npm tarball ships every exports target (https://github.com/mike-north/eslint-sh/issues/111, criterion 1)', () => {
  it('packs the file behind each condition of each package.json exports entry, including the syntax subpaths', () => {
    const manifest = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')) as {
      exports: Record<string, Record<string, string>>;
    };
    const targets = Object.values(manifest.exports).flatMap((conditions) =>
      Object.values(conditions).map((target) => target.replace(/^\.\//, '')),
    );
    const packedPaths = readPackedPaths();

    // The subpaths this issue adds are among the targets checked below.
    expect(targets).toEqual(
      expect.arrayContaining([
        'dist/eslint-plugin-syntax.d.ts',
        'dist/syntax/index.js',
        'dist/eslint-plugin-syntax-analyze.d.ts',
        'dist/syntax/analyze.js',
      ]),
    );
    for (const target of targets) {
      expect(packedPaths).toContain(target);
    }
  }, 60_000);
});

/**
 * Packs the real tarball (not `--dry-run`) into a scratch directory, extracts it, and returns
 * the extracted `package/` root. The caller removes `scratch` when done.
 */
function packAndExtract(scratch: string): string {
  const stdout = execFileSync(
    'npm',
    ['pack', '--json', '--ignore-scripts', '--pack-destination', scratch],
    { cwd: packageDir, encoding: 'utf8' },
  );
  const jsonStart = stdout.indexOf('[');
  if (jsonStart === -1) {
    throw new Error(`npm pack --json produced no JSON array:\n${stdout}`);
  }
  const parsed = JSON.parse(stdout.slice(jsonStart)) as [{ filename: string }];
  execFileSync('tar', ['-xzf', join(scratch, parsed[0].filename), '-C', scratch]);
  return join(scratch, 'package');
}

describe('the real npm tarball is self-consistent about source maps (https://github.com/mike-north/eslint-sh/issues/223)', () => {
  it('ships no .map files and no sourceMappingURL comment pointing at one', () => {
    const scratch = mkdtempSync(join(tmpdir(), 'eslint-plugin-pack-'));
    try {
      const root = packAndExtract(scratch);
      const files = readdirSync(root, { recursive: true, encoding: 'utf8' });

      // The tarball really was extracted: the entry point is there.
      expect(files).toContain(join('dist', 'index.js'));
      expect(files.filter((file) => file.endsWith('.map'))).toEqual([]);

      const withMapComment = files
        .filter((file) => /\.(?:js|d\.ts)$/u.test(file))
        .filter((file) => readFileSync(join(root, file), 'utf8').includes('sourceMappingURL'));
      expect(withMapComment).toEqual([]);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }, 60_000);
});
