/**
 * The lint workspace owns the plugin, facade and example rule packs. Formatting and
 * source-preserving editing belong to sh-codemod, which is maintained independently.
 * Explicit inventories keep discovery from silently certifying a missing consumer.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { parse } from 'yaml';

/** Reads are anchored to this repository, independent of the test runner's cwd. */
const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const json = (path) => JSON.parse(read(path));
/** These are the complete package roots; syntax subpaths belong to their parent package. */
const PACKAGES = [
  ['examples/container-entrypoint-pack', 'example-container-entrypoint-pack'],
  ['examples/third-party-pack', 'example-shell-rule-pack'],
  ['packages/eslint-plugin', '@eslint-sh/eslint-plugin'],
  ['packages/eslint-sh', 'eslint-sh'],
];

/** Enumerate actual files without crossing package-manager symlinks or generated outputs. */
function files(path) {
  return readdirSync(new URL(path, root), { withFileTypes: true }).flatMap((entry) => {
    const child = `${path}/${entry.name}`;
    return entry.isDirectory() ? files(child) : entry.isFile() ? [child] : [];
  });
}

test('workspace package and TypeScript project inventories contain only lint consumers', () => {
  const actual = ['examples', 'packages']
    .flatMap((parent) =>
      readdirSync(new URL(parent, root), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => `${parent}/${entry.name}`),
    )
    .sort();
  assert.deepEqual(
    actual,
    PACKAGES.map(([path]) => path),
  );
  for (const [path, name] of PACKAGES) assert.equal(json(`${path}/package.json`).name, name);
  assert.deepEqual(
    json('tsconfig.json')
      .references.map(({ path }) => path)
      .sort(),
    PACKAGES.map(([path]) => path),
  );
});

test('remaining public type targets are complete for both lint packages and both examples', () => {
  const actual = new Set();
  /** Every nested types condition is a consumer entry, including future module-system branches. */
  function visit(value, path) {
    if (value === null || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
      if (key === 'types' && typeof child === 'string')
        actual.add(`${path}/${child.replace(/^\.\//u, '')}`);
      else visit(child, path);
    }
  }
  for (const parent of ['packages', 'examples']) {
    for (const entry of readdirSync(new URL(parent, root), { withFileTypes: true })) {
      if (entry.isDirectory())
        visit(json(`${parent}/${entry.name}/package.json`), `${parent}/${entry.name}`);
    }
  }
  assert.deepEqual([...actual].sort(), [
    'examples/container-entrypoint-pack/dist/index.d.ts',
    'examples/third-party-pack/dist/index.d.ts',
    'packages/eslint-plugin/dist/eslint-plugin-syntax-analyze.d.ts',
    'packages/eslint-plugin/dist/eslint-plugin-syntax.d.ts',
    'packages/eslint-plugin/dist/eslint-plugin.d.ts',
    'packages/eslint-sh/dist/eslint-sh-syntax-analyze.d.ts',
    'packages/eslint-sh/dist/eslint-sh-syntax.d.ts',
    'packages/eslint-sh/dist/eslint-sh.d.ts',
  ]);
});

test('pending changesets name existing workspace packages', () => {
  const names = new Set(PACKAGES.map(([, name]) => name));
  for (const path of files('.changeset').filter((path) => path.endsWith('.md'))) {
    const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(read(path));
    if (!frontmatter) continue;
    for (const name of Object.keys(parse(frontmatter[1]) ?? {})) {
      assert.ok(names.has(name), `${path} names absent package ${name}`);
    }
  }
});

test('active build and docs inputs contain no removed service project', () => {
  for (const path of [
    'package.json',
    'tsconfig.json',
    'nx.json',
    'pnpm-lock.yaml',
    'scripts/materialize-shared-source.mjs',
    'scripts/typescript-standards.test.mjs',
  ]) {
    assert.doesNotMatch(
      read(path),
      /(?:@eslint-sh\/ast-services|packages\/ast-services|ast-services\.api)/u,
      path,
    );
  }
  assert.equal(existsSync(new URL('packages/ast-services/package.json', root)), false);
  assert.deepEqual(
    readdirSync(new URL('docs', root)).filter((name) => name.startsWith('ast-services')),
    [],
  );
  assert.doesNotMatch(read('docs/index.md'), /ast-services/u);
  for (const path of [
    'api-docs-temp/ast-services.api.json',
    'api-report-combined/ast-services.api.md',
  ]) {
    assert.equal(existsSync(new URL(path, root)), false, path);
  }
});

test('lint runtime and manifests have no service or codemod runtime dependency', () => {
  for (const [path] of PACKAGES) {
    const manifest = json(`${path}/package.json`);
    for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
      assert.equal(manifest[field]?.['@eslint-sh/ast-services'], undefined);
      assert.equal(manifest[field]?.['sh-codemod'], undefined);
    }
    for (const file of files(`${path}/src`).filter((file) => /\.[cm]?ts$/u.test(file))) {
      assert.doesNotMatch(
        read(file),
        /(?:from\s*|import\s*\(|require\s*\()\s*['"](?:@eslint-sh\/ast-services|sh-codemod)(?:\/|['"])/u,
        file,
      );
    }
  }
});
