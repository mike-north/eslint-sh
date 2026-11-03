/**
 * Registry consumers must be able to follow same-package documentation links using only
 * their tarball. Pack and extract both public packages, then inspect the received Markdown
 * rather than assuming the source tree or package.json allowlist describes what npm shipped.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { brokenDocLinks } from './packed-doc-links.js';

/** Each fixture and archive owns its temporary files, including npm's cache. */
const temporaryDirectories: string[] = [];

/** Allocate an isolated directory whose lifetime ends after its test. */
function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'eslint-sh-doc-links-'));
  temporaryDirectories.push(directory);
  return directory;
}

/** Materialize hand-written consumer outcomes without relying on repository doc contents. */
function fixture(files: Readonly<Record<string, string>>): string {
  const root = temporaryDirectory();
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('same-package documentation link contract', () => {
  it('resolves inline, image and reference links from each document, including directories and encoded paths', () => {
    const root = fixture({
      'README.md': [
        '[guide](./docs/guide.md#details)',
        '[rules](docs/rules/)',
        '[reference][guide]',
        '[guide]: <docs/guide.md> "Guide"',
        '![image](docs/image.svg)',
        '[space](<docs/with%20space.md?raw=1#heading>)',
      ].join('\n\n'),
      'docs/guide.md': '[home](../README.md) [example](./examples/rule.mjs)',
      'docs/examples/rule.mjs': 'export default {};',
      'docs/rules/rule.md': '# Rule',
      'docs/image.svg': '<svg/>',
      'docs/with space.md': '# Heading',
    });
    expect(brokenDocLinks(root)).toEqual([]);
  });

  it('finds future unshipped targets from both the README and nested docs without a target allowlist', () => {
    const root = fixture({
      'README.md': '[future](docs/future.md) [reference][missing]\n\n[missing]: ./docs/ref.md',
      'docs/guide.md': '[example](examples/missing.mjs)',
    });
    expect(brokenDocLinks(root)).toEqual([
      'README.md -> docs/future.md',
      'README.md -> ./docs/ref.md',
      'docs/guide.md -> examples/missing.mjs',
    ]);
  });

  it('rejects a README whose linked docs were omitted from the package', () => {
    const root = fixture({ 'README.md': '[cookbook](./docs/selectors.md)' });
    expect(brokenDocLinks(root)).toEqual(['README.md -> ./docs/selectors.md']);
  });

  it('reports malformed percent encoding with document context and continues checking links', () => {
    const root = fixture({
      'README.md': '[malformed](./docs/%E0%A4.md) [missing](./docs/missing.md)',
    });
    expect(brokenDocLinks(root)).toEqual([
      'README.md -> ./docs/%E0%A4.md',
      'README.md -> ./docs/missing.md',
    ]);
  });

  it('rejects links outside the package even when the target exists on disk', () => {
    const outer = fixture({
      'outside.md': '# Outside',
      'package/README.md': '[out](../outside.md)',
    });
    expect(brokenDocLinks(join(outer, 'package'))).toEqual(['README.md -> ../outside.md']);
  });

  it('reports escaping and unreadable targets without allowing filesystem errors to abort the scan', () => {
    const outer = fixture({
      'package/README.md': '[outside](../loop) [inside](./loop)',
    });
    // Following either self-referential symlink raises ELOOP. The outside path must be
    // rejected before lookup; the inside failure must still retain its document context.
    symlinkSync('loop', join(outer, 'loop'));
    symlinkSync('loop', join(outer, 'package', 'loop'));
    expect(brokenDocLinks(join(outer, 'package'))).toEqual([
      'README.md -> ../loop',
      'README.md -> ./loop',
    ]);
  });

  it('ignores external URLs, fragment-only links, and example links inside code', () => {
    const root = fixture({
      'README.md': [
        '[public GitHub](https://github.com/mike-north/eslint-sh/blob/main/design/PACKAGES.md)',
        '[CDN](//example.com/guide.md)',
        '[mail](mailto:docs@example.com)',
        '[heading](#heading)',
        '`[inline example](missing.md)`',
        '```md\n[fenced example](missing.md)\n```',
        '    [indented example](missing.md)',
      ].join('\n\n'),
    });
    expect(brokenDocLinks(root)).toEqual([]);
  });
});

/** Both packages are checked by the existing plugin Vitest target in CI. */
const packagesDirectory = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Check npm's artifact and pnpm's release path, which also rewrites workspace dependencies. */
const packCases = ['npm', 'pnpm'].flatMap((packer) =>
  ['eslint-plugin', 'eslint-sh'].map((packageName) => ({ packer, packageName })),
);

describe.each(packCases)(
  '$packer: $packageName packed documentation',
  ({ packer, packageName }) => {
    it('resolves every same-package README and doc link inside the extracted npm tarball', () => {
      const scratch = temporaryDirectory();
      // prepack regenerates declarations; the normal build/check gate owns that work. Skipping
      // lifecycle scripts avoids concurrent writes without changing the documentation payload.
      execFileSync(
        packer,
        [
          'pack',
          packer === 'npm' ? '--ignore-scripts' : '--config.ignore-scripts=true',
          '--pack-destination',
          scratch,
        ],
        {
          cwd: join(packagesDirectory, packageName),
          env: { ...process.env, npm_config_cache: join(scratch, 'npm-cache') },
          stdio: 'pipe',
          timeout: 30_000,
        },
      );
      const archives = readdirSync(scratch).filter((path) => path.endsWith('.tgz'));
      expect(archives).toHaveLength(1);
      const archive = archives[0];
      if (!archive) {
        throw new Error(`${packer} pack did not produce an archive`);
      }
      execFileSync('tar', ['-xzf', join(scratch, archive), '-C', scratch], { timeout: 10_000 });
      expect(brokenDocLinks(join(scratch, 'package'))).toEqual([]);
    }, 60_000);
  },
);
