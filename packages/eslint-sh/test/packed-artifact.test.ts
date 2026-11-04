/**
 * Packaging-boundary regression test for https://github.com/mike-north/eslint-sh/issues/223:
 * the published `eslint-sh` tarball must not ship source maps whose `sources` point at
 * `../src/*.ts`, which `files` does not pack. The package ships no maps at all (the same choice
 * `@eslint-sh/eslint-plugin` makes), so this packs the real tarball with `npm pack`, extracts it,
 * and checks that no `.map` file and no `sourceMappingURL` comment is in it.
 *
 * `--ignore-scripts` skips `prepack` (`api-extractor run`): the packed file set does not depend
 * on regenerating the declaration rollups, and skipping it keeps stdout to the JSON payload.
 *
 * @see https://docs.npmjs.com/cli/v10/commands/npm-pack — `--json` output shape
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..');

describe('the real eslint-sh tarball is self-consistent about source maps', () => {
  it('ships no .map files and no sourceMappingURL comment pointing at one', () => {
    const scratch = mkdtempSync(join(tmpdir(), 'eslint-sh-pack-'));
    try {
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
      const root = join(scratch, 'package');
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
