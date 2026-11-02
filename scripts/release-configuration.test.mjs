/**
 * Publishing depends on the workflow identity and the package's repository identity.
 * These checks keep OIDC credentials available to the existing Changesets path and
 * keep publishing independent of long-lived credentials; they do not authenticate to npm.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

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
