/**
 * Publishing depends on the workflow identity and the package's repository identity.
 * These checks keep OIDC credentials available to the existing Changesets path and
 * keep publishing independent of long-lived credentials; they do not authenticate to npm.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Repository-relative reads keep these configuration checks independent of the caller's cwd. */
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const workflow = read('.github/workflows/release.yml');

/** Selects one uses action and stops at the next list entry, excluding later workflow steps. */
function actionStep(source, action) {
  return source.split(`- uses: ${action}@`)[1]?.split(/\n\s+- /)[0] ?? '';
}

/** The publish command and its credentials/provenance must belong to the Changesets step. */
function assertChangesetsConfiguration(step) {
  assert.match(step, /publish:\s*pnpm release/);
  assert.match(step, /GITHUB_TOKEN:\s*\$\{\{ secrets\.GITHUB_TOKEN \}\}/);
  assert.match(step, /NPM_CONFIG_PROVENANCE:\s*true/);
}

const setupNode = actionStep(workflow, 'actions/setup-node');
const changesets = actionStep(workflow, 'changesets/action');

// Each required setting appears only in the following step for its adversarial case.
for (const setting of [
  'publish: pnpm release',
  'GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}',
  'NPM_CONFIG_PROVENANCE: true',
]) {
  test(`Changesets rejects ${setting.split(':')[0]} supplied only by a later step`, () => {
    const fixture = `steps:
      - uses: changesets/action@v1
        with:
          publish: pnpm release
        env:
          GITHUB_TOKEN: \${{ secrets.GITHUB_TOKEN }}
          NPM_CONFIG_PROVENANCE: true
      - uses: unrelated/action@v1
        env:
          ${setting}
`;
    const missingFromChangesets = fixture.replace(setting, 'unrelated: true');
    assert.throws(() =>
      assertChangesetsConfiguration(actionStep(missingFromChangesets, 'changesets/action')),
    );
  });
}

test('release pins its validated Node runtime independently of compatibility CI', () => {
  const version = setupNode.match(/node-version:\s*['"]?(\d+)\.(\d+)\.(\d+)/);
  assert.ok(version, 'release must pin its own Node version instead of the compatibility baseline');
  const [major, minor] = version.slice(1).map(Number);
  assert.ok(
    major > 24 || (major === 24 && minor >= 14),
    'release runtime must be Node 24.14 or newer',
  );
  assert.doesNotMatch(setupNode, /node-version-file:/);
});

test('OIDC publishing retains its workflow identity without static token overrides', () => {
  assert.match(workflow, /on:\s*\n\s+push:\s*\n\s+branches:\s*\[main\]/);
  assert.match(workflow, /id-token:\s*write/);
  assert.match(workflow, /environment:\s*npm-publish/);
  assertChangesetsConfiguration(changesets);
  assert.doesNotMatch(workflow, /NPM_TOKEN|NODE_AUTH_TOKEN|_authToken/);
  assert.doesNotMatch(read('.npmrc'), /_authToken|_auth\s*=/);
  const root = JSON.parse(read('package.json'));
  assert.equal(root.scripts.release, 'pnpm build && changeset publish');
});

for (const directory of ['eslint-plugin', 'eslint-sh']) {
  test(`${directory} identifies the actual GitHub repository and package directory`, () => {
    const manifest = JSON.parse(read(`packages/${directory}/package.json`));
    assert.deepEqual(manifest.repository, {
      type: 'git',
      url: 'git+https://github.com/mike-north/eslint-sh.git',
      directory: `packages/${directory}`,
    });
    assert.equal(manifest.publishConfig.access, 'public');
  });
}

/**
 * Example packages under `examples/` are private demonstrations, never releases. A pack that
 * declares a real peer range on a package being bumped makes Changesets plan a major bump for
 * it, which would land in the Version Packages PR, so each example must be in the config's
 * `ignore` list.
 */
const examplePackageNames = readdirSync(new URL('../examples/', import.meta.url), {
  withFileTypes: true,
})
  .filter((entry) => entry.isDirectory())
  .map((entry) => JSON.parse(read(`examples/${entry.name}/package.json`)).name);

test('every examples/* package is ignored by Changesets', () => {
  const { ignore } = JSON.parse(read('.changeset/config.json'));

  assert.ok(examplePackageNames.length > 0, 'expected at least one example package');
  for (const name of examplePackageNames) {
    assert.ok(ignore.includes(name), `${name} must be listed in .changeset/config.json "ignore"`);
  }
});

/**
 * The release plan is assembled from the pending changesets with Changesets' own libraries, loaded
 * through `@changesets/cli` (which depends on them) so no git base branch is needed. The pending
 * changesets bump the plugin, and the example pack depends on it through its peer range.
 */
test('no examples/* package appears in the release plan with a version bump', async () => {
  const fromCli = createRequire(
    createRequire(import.meta.url).resolve('@changesets/cli/package.json'),
  );
  /** A package's callable export, whether it is ESM or a CommonJS `exports.default`. */
  const load = async (name) => {
    const { default: exported } = await import(pathToFileURL(fromCli.resolve(name)).href);
    return exported?.default ?? exported;
  };
  const repoRoot = fileURLToPath(new URL('..', import.meta.url));

  const { getPackages } = await import(
    pathToFileURL(fromCli.resolve('@manypkg/get-packages')).href
  );
  const packages = await getPackages(repoRoot);
  const config = await (
    await import(pathToFileURL(fromCli.resolve('@changesets/config')).href)
  ).read(repoRoot, packages);
  const changesets = await (await load('@changesets/read'))(repoRoot);
  const plan = (await load('@changesets/assemble-release-plan'))(
    changesets,
    packages,
    config,
    undefined,
  );

  const bumped = plan.releases.filter(({ type }) => type !== 'none').map(({ name }) => name);
  assert.ok(bumped.includes('@eslint-sh/eslint-plugin'), 'expected the plugin in the plan');
  for (const name of examplePackageNames) {
    assert.ok(!bumped.includes(name), `${name} must not be released: planned bumps are ${bumped}`);
  }
});

/**
 * Every workspace package manifest, from the `packages` globs in `pnpm-workspace.yaml`. Each glob
 * there is one directory level (`packages/*`, `examples/*`), so a directory listing resolves it.
 */
function workspaceManifests() {
  return ['packages', 'examples'].flatMap((parent) =>
    readdirSync(new URL(`../${parent}/`, import.meta.url), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => JSON.parse(read(`${parent}/${entry.name}/package.json`))),
  );
}

/**
 * The manifest fields whose entries a consumer's install must resolve from the registry:
 * `dependencies` are installed with the package, `peerDependencies` are required beside it (and
 * installed automatically by npm 7+ and pnpm), and `optionalDependencies` are installed when they
 * can be. `devDependencies` are never installed for consumers, so they are exempt.
 */
const CONSUMER_DEPENDENCY_FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies'];

/**
 * Each consumer-facing dependency a published package has on a private workspace package, as
 * `dependent -> dependency (field)`. Changesets never publishes a private package, so a published
 * package that names one in any of {@link CONSUMER_DEPENDENCY_FIELDS} would release a tarball
 * that cannot be installed as declared. Private dependents are never released, so they do not
 * count. There are no exceptions: the fix is to publish the dependency first.
 */
function publishedDependenciesOnPrivatePackages(manifests) {
  const privateNames = new Set(manifests.filter((m) => m.private === true).map((m) => m.name));
  return manifests
    .filter((m) => m.private !== true)
    .flatMap((m) =>
      CONSUMER_DEPENDENCY_FIELDS.flatMap((field) =>
        Object.keys(m[field] ?? {})
          .filter((name) => privateNames.has(name))
          .map((name) => `${m.name} -> ${name} (${field})`),
      ),
    );
}

test('the private-dependency guard flags every consumer-facing field of published packages', () => {
  const fixtures = [
    { name: 'runtime', dependencies: { hidden: 'workspace:*', open: 'workspace:*' } },
    { name: 'peer', peerDependencies: { hidden: '^1.0.0', open: '^1.0.0' } },
    { name: 'optional', optionalDependencies: { hidden: 'workspace:*' } },
    { name: 'dev-only', devDependencies: { hidden: 'workspace:*' } },
    { name: 'demo', private: true, dependencies: { hidden: 'workspace:*' } },
    { name: 'hidden', private: true },
    { name: 'open' },
  ];
  assert.deepEqual(publishedDependenciesOnPrivatePackages(fixtures), [
    'runtime -> hidden (dependencies)',
    'peer -> hidden (peerDependencies)',
    'optional -> hidden (optionalDependencies)',
  ]);
});

test('no published package depends on a private workspace package for consumers', () => {
  assert.deepEqual(publishedDependenciesOnPrivatePackages(workspaceManifests()), []);
});
