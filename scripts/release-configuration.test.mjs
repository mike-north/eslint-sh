/**
 * Release checks cover workflow authority, installed Changesets behavior, and package identity.
 * Local Git and registry fixtures exercise versioning and read-only publish planning; no test
 * runs a release, authenticates to GitHub/npm, or allows a registry write.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  readFileSync,
  readdirSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  writeFileSync,
  rmSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import { minVersion, subset } from 'semver';
import {
  fixtureToolchainPath,
  isJavaScriptEntry,
  releaseFixture,
} from './release-configuration.fixtures.mjs';

for (const [layout, filename, contents, mode] of [
  ['executable', 'pnpm-native', '#!/bin/sh\nprintf "native 12\\n"\n', 0o755],
  ['JavaScript entry', 'pnpm.cjs', "console.log('javascript 12');\n", 0o644],
]) {
  test(`release fixtures run the launching pnpm with a placeholder sibling: ${layout}`, async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'release-toolchain-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const installed = join(root, 'installed');
    mkdirSync(installed);
    const entry = join(installed, filename);
    writeFileSync(entry, contents, { mode });
    writeFileSync(join(installed, 'pnpm'), '# placeholder without a shebang\n', { mode: 0o755 });
    const path = await fixtureToolchainPath(join(root, 'fixture'), entry, process.env.PATH);
    const result = spawnSync('pnpm', ['--version'], { env: { PATH: path }, encoding: 'utf8' });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), layout === 'executable' ? 'native 12' : 'javascript 12');
  });
}

test('release fixture dry run uses a non-executable JavaScript pnpm entry', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'release-js-pnpm-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const entry = join(root, 'pnpm.cjs');
  assert.ok(process.env.npm_execpath);
  const launchingPnpm = realpathSync(process.env.npm_execpath);
  const command = isJavaScriptEntry(launchingPnpm) ? process.execPath : launchingPnpm;
  const prefix = isJavaScriptEntry(launchingPnpm) ? [launchingPnpm] : [];
  writeFileSync(
    entry,
    `const { spawnSync } = require('node:child_process');\n` +
      `const result = spawnSync(${JSON.stringify(command)}, ${JSON.stringify(prefix)}.concat(process.argv.slice(2)), { stdio: 'inherit' });\n` +
      `if (result.error) throw result.error;\nprocess.exit(result.status);\n`,
    { mode: 0o644 },
  );
  const fixture = await releaseFixture(t, entry);
  const checkout = await fixture.clone(0);
  const versioned = await fixture.version(checkout);
  assert.equal(versioned.status, 0, versioned.stdout + versioned.stderr);
  const result = await fixture.dryRun(checkout, 'plugin');
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

/** Repository-relative reads keep these checks independent of the caller's cwd. */
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const workflow = read('.github/workflows/release.yml');
const release = parse(workflow);

/** Finds an action in one job; later steps and other jobs cannot supply its inputs or environment. */
function actionStep(job, action) {
  return job?.steps?.find((step) => step.uses?.startsWith(`${action}@`));
}

/**
 * Allowed inputs from each sub-action's action.yml at the pinned v2.1.2 commit. The sub-actions
 * use `script`, unlike the combined action's `publish-script`/`version-script` inputs.
 */
const CHANGESETS_ACTION_INPUTS = {
  'select-mode': ['cwd'],
  version: [
    'github-token',
    'script',
    'commit-message',
    'pr-title',
    'pr-draft',
    'pr-base-branch',
    'push-with-git-cli',
    'cwd',
  ],
  publish: [
    'github-token',
    'script',
    'pack-dir-artifact-id',
    'create-github-releases',
    'push-git-tags',
    'cwd',
  ],
};

/** Checks actual YAML keys, including those after comments, blank lines, or differently ordered inputs. */
function assertChangesetsConfiguration(step, mode) {
  assert.ok(step, `missing changesets/action/${mode}`);
  for (const input of Object.keys(step.with ?? {})) {
    assert.ok(CHANGESETS_ACTION_INPUTS[mode].includes(input), `${input} is not a ${mode} input`);
  }
  if (mode !== 'select-mode') {
    assert.equal(step.with?.['github-token'], '${{ secrets.GITHUB_TOKEN }}');
  }
  assert.equal(step.env?.GITHUB_TOKEN, undefined, 'v2 authenticates through github-token');
  if (mode === 'publish') {
    assert.equal(step.with?.script, 'pnpm release');
  }
}

/**
 * The mode selector owns routing only. Versioning can write the generated PR, while publishing
 * alone can request OIDC and use the npm-publish environment. Exact grants reject privilege drift.
 */
function assertReleaseJobs(document) {
  assert.deepEqual(document.permissions, {});
  assert.deepEqual(Object.keys(document.jobs), ['select-mode', 'version', 'publish']);
  const selection = document.jobs['select-mode'];
  const selector = actionStep(selection, 'changesets/action/select-mode');
  assert.equal(selector?.id, 'select-mode');
  assert.deepEqual(selection.outputs, { mode: '${{ steps.select-mode.outputs.mode }}' });
  assert.deepEqual(selection.permissions, { contents: 'read' });
  assert.equal(selection.environment, undefined);
  assertChangesetsConfiguration(selector, 'select-mode');
  for (const mode of ['version', 'publish']) {
    const job = document.jobs[mode];
    assert.equal(job.needs, 'select-mode');
    assert.equal(job.if, `needs.select-mode.outputs.mode == '${mode}'`);
    assertChangesetsConfiguration(actionStep(job, `changesets/action/${mode}`), mode);
  }
  assert.deepEqual(document.jobs.version.permissions, {
    contents: 'write',
    'pull-requests': 'write',
  });
  assert.equal(document.jobs.version.environment, undefined);
  assert.deepEqual(document.jobs.publish.permissions, { contents: 'write', 'id-token': 'write' });
  assert.equal(document.jobs.publish.environment, 'npm-publish');
}

/** The selector and both writing jobs share one lock; publication must finish before another run starts. */
function assertReleaseConcurrency(document) {
  assert.deepEqual(document.concurrency, {
    group: '${{ github.workflow }}-${{ github.ref }}',
    'cancel-in-progress': false,
    queue: 'max',
  });
}

test('release concurrency serializes the entire workflow without cancelling publication', () => {
  assertReleaseConcurrency(release);
});

test('release concurrency rejects a missing lock, cancellation, or a per-run lock', () => {
  const fixture = {
    concurrency: {
      group: '${{ github.workflow }}-${{ github.ref }}',
      'cancel-in-progress': false,
      queue: 'max',
    },
  };
  assert.doesNotThrow(() => assertReleaseConcurrency(fixture));
  assert.throws(() => assertReleaseConcurrency({}));
  for (const change of [
    { 'cancel-in-progress': true },
    { group: '${{ github.run_id }}' },
    { queue: 'single' },
  ]) {
    assert.throws(() =>
      assertReleaseConcurrency({ concurrency: { ...fixture.concurrency, ...change } }),
    );
  }
});

/** Every admitted event must inspect its own snapshot, even if a newer main commit exists. */
function assertEventSelection(document) {
  const selection = document.jobs['select-mode'];
  assert.equal(selection.if, undefined, 'a queued event must reach selection');
  assert.equal(actionStep(selection, 'actions/checkout').with?.ref, undefined);
  assert.deepEqual(
    selection.steps.map((step) => step.uses?.split('@')[0] ?? step.run),
    [
      'actions/checkout',
      'pnpm/action-setup',
      'actions/setup-node',
      'pnpm install --frozen-lockfile',
      'pnpm check:release-series',
      'changesets/action/select-mode',
    ],
    'selection must use the upstream setup and selector without an event-suppression step',
  );
  for (const step of selection.steps) {
    assert.equal(
      step.if,
      undefined,
      'each admitted event must execute the selector setup and action',
    );
  }
}

test('every queued event selects from its triggering commit without a freshness guard', () => {
  assertEventSelection(release);
});

test('event selection rejects branch-tip checkout or conditional suppression', () => {
  assert.doesNotThrow(() => assertEventSelection(release));
  for (const mutate of [
    (document) => {
      document.jobs['select-mode'].if = 'github.sha == vars.CURRENT_MAIN';
    },
    (document) => {
      actionStep(document.jobs['select-mode'], 'actions/checkout').with.ref = '${{ github.ref }}';
    },
    (document) => {
      actionStep(document.jobs['select-mode'], 'changesets/action/select-mode').if =
        "steps.fresh.outputs.current == 'true'";
    },
    (document) => {
      document.jobs['select-mode'].steps.unshift({ run: 'exit 0', id: 'freshness' });
    },
  ]) {
    const changed = structuredClone(release);
    mutate(changed);
    assert.throws(() => assertEventSelection(changed));
  }
});

for (const mode of ['version', 'publish']) {
  test(`${mode} rejects token or command inputs supplied only by a later step`, () => {
    const job = {
      steps: [
        { uses: `changesets/action/${mode}@v2`, with: {} },
        {
          uses: 'unrelated/action@v1',
          with: { 'github-token': '${{ secrets.GITHUB_TOKEN }}', script: 'pnpm release' },
        },
      ],
    };
    assert.throws(() =>
      assertChangesetsConfiguration(actionStep(job, `changesets/action/${mode}`), mode),
    );
  });
}

test('Changesets rejects unsupported inputs after comments and blank lines', () => {
  const fixture = parse(`steps:
  - uses: changesets/action/version@v2
    with:
      github-token: \${{ secrets.GITHUB_TOKEN }}
      # Comments must not hide the following input.

      unsupported-input: true
`);
  assert.throws(() =>
    assertChangesetsConfiguration(actionStep(fixture, 'changesets/action/version'), 'version'),
  );
});

test('Changesets rejects combined-action inputs and ignored token variables on sub-actions', () => {
  const valid = {
    with: { 'github-token': '${{ secrets.GITHUB_TOKEN }}', script: 'pnpm release' },
  };
  assert.doesNotThrow(() => assertChangesetsConfiguration(valid, 'publish'));
  for (const input of ['publish', 'publish-script', 'commitMode']) {
    assert.throws(() =>
      assertChangesetsConfiguration(
        { ...valid, with: { ...valid.with, [input]: true } },
        'publish',
      ),
    );
  }
  assert.throws(() =>
    assertChangesetsConfiguration(
      { ...valid, env: { ...valid.env, GITHUB_TOKEN: 'ignored' } },
      'publish',
    ),
  );
});

/**
 * Provenance belongs to the publishing job so its package-manager processes inherit one policy.
 * Other scopes must not supply or override it. The key is intentionally not prescribed: the
 * real pnpm reader below must recognize it instead of merely satisfying a spelling assertion.
 */
function provenanceSetting(document) {
  const assignments = (env) =>
    Object.entries(env ?? {}).filter(([key]) => /provenance$/i.test(key));
  assert.deepEqual(assignments(document.env), [], 'provenance must not be workflow-wide');
  for (const [name, job] of Object.entries(document.jobs)) {
    if (name !== 'publish') {
      assert.deepEqual(assignments(job.env), [], `${name} must not configure provenance`);
    }
    for (const step of job.steps) {
      assert.deepEqual(assignments(step.env), [], 'steps must inherit the publishing job policy');
    }
  }
  const settings = assignments(document.jobs.publish.env);
  assert.equal(settings.length, 1, 'the publishing job must have one provenance assignment');
  const [[name, value]] = settings;
  return { name, value };
}

/**
 * Query the installed package manager without publishing or authenticating. Clearing inherited
 * provenance settings prevents a user's shell from masking a workflow key that pnpm ignores.
 * JSON output distinguishes boolean false from an unset value or a truthy string "false".
 * An unset value is empty output in pnpm 11 and JSON null in pnpm 12; both mean absence.
 */
function pnpmProvenance(name, value) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !/^(npm|pnpm)_config_provenance$/i.test(key)),
  );
  const result = spawnSync('pnpm', ['config', 'get', 'provenance', '--json'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: { ...env, [name]: value },
    encoding: 'utf8',
    timeout: 30_000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim() ? (JSON.parse(result.stdout) ?? undefined) : undefined;
}

test('provenance is explicitly requested only for a public source repository', () => {
  assert.equal(provenanceSetting(release).value, '${{ github.event.repository.private == false }}');
});

for (const [visibility, isPrivate] of [
  ['private', true],
  ['public', false],
]) {
  test(`pnpm reads the ${visibility}-repository provenance policy as a boolean`, () => {
    const { name } = provenanceSetting(release);
    assert.equal(pnpmProvenance(name, String(isPrivate === false)), !isPrivate);
  });
}

test('the actual pnpm reader exposes the ignored legacy npm provenance variable', () => {
  assert.equal(pnpmProvenance('NPM_CONFIG_PROVENANCE', 'true'), undefined);
});

test('provenance cannot be moved outside the publishing job or overridden by a step', () => {
  const fixture = {
    jobs: { version: { steps: [] }, publish: { env: { pnpm_config_provenance: true }, steps: [] } },
  };
  assert.doesNotThrow(() => provenanceSetting(fixture));
  for (const mutate of [
    (document) => {
      document.env = { pnpm_config_provenance: true };
    },
    (document) => {
      document.jobs.version.env = { pnpm_config_provenance: true };
    },
    (document) => {
      document.jobs.publish.steps.push({ env: { pnpm_config_provenance: false } });
    },
    (document) => {
      document.jobs.publish.env.NPM_CONFIG_PROVENANCE = true;
    },
    (document) => {
      delete document.jobs.publish.env;
    },
  ]) {
    const changed = structuredClone(fixture);
    mutate(changed);
    assert.throws(() => provenanceSetting(changed));
  }
});

test('release routing separates version authority from publish-only OIDC', () => {
  assertReleaseJobs(release);
});

test('release routing rejects a version-only publish, missing publish route, and widened OIDC', () => {
  for (const mutate of [
    (document) => {
      document.jobs.publish.if = "needs.select-mode.outputs.mode == 'version'";
    },
    (document) => {
      document.jobs.publish.if = "needs.select-mode.outputs.mode == 'none'";
    },
    (document) => {
      document.jobs.version.permissions['id-token'] = 'write';
    },
    (document) => {
      document.permissions = { 'id-token': 'write' };
    },
  ]) {
    const changed = structuredClone(release);
    // Baseline validation prevents an unrelated pre-existing defect from making mutations pass.
    assert.doesNotThrow(() => assertReleaseJobs(changed));
    mutate(changed);
    assert.throws(() => assertReleaseJobs(changed));
  }
});

test('release jobs retain their workflow identity, runtime, build, and uncached installs', () => {
  assert.deepEqual(release.on, { push: { branches: ['main'] } });
  for (const job of Object.values(release.jobs)) {
    const checkout = actionStep(job, 'actions/checkout');
    assert.equal(checkout?.with?.['persist-credentials'], false);
    const setup = actionStep(job, 'actions/setup-node');
    assert.equal(setup?.with?.['node-version'], '24.14.0');
    assert.equal(setup?.with?.cache, undefined);
    assert.ok(job.steps.some((step) => step.run === 'pnpm install --frozen-lockfile'));
    assert.ok(job.steps.every((step) => !step.uses?.startsWith('actions/cache@')));
  }
  assert.ok(release.jobs.publish.steps.some((step) => step.run === 'pnpm build'));
  assert.doesNotMatch(workflow, /NPM_TOKEN|NODE_AUTH_TOKEN|_authToken/);
  assert.doesNotMatch(read('.npmrc'), /_authToken|_auth\s*=/);
  assert.equal(
    JSON.parse(read('package.json')).scripts.release,
    'pnpm check:release-series && pnpm build && changeset publish',
  );
});

test('versioning exposes unauthenticated shallow fetches and works with full or public history', async (t) => {
  const fixture = await releaseFixture(t);
  const shallow = await fixture.clone(1);
  const failed = await fixture.version(shallow);
  assert.notEqual(failed.status, 0, 'private shallow checkout must expose the missing credential');
  assert.match(failed.stdout + failed.stderr, /could not read Username/);
  assert.match(failed.stdout + failed.stderr, /deepenCloneBy/);
  const publicClone = await fixture.clone(1, 'public');
  const publicVersion = await fixture.version(publicClone);
  assert.equal(publicVersion.status, 0, publicVersion.stdout + publicVersion.stderr);
  assert.equal((await fixture.manifest(publicClone, 'plugin')).version, '1.0.1');
  const requestCount = fixture.requests.length;
  // Use the workflow's checkout depth so reverting to the default shallow checkout breaks this test.
  const job = release.jobs.version ?? Object.values(release.jobs)[0];
  const depth = actionStep(job, 'actions/checkout')?.with?.['fetch-depth'] ?? 1;
  const checkout = await fixture.clone(depth);
  const versioned = await fixture.version(checkout);
  assert.equal(versioned.status, 0, versioned.stdout + versioned.stderr);
  assert.equal((await fixture.manifest(checkout, 'plugin')).version, '1.0.1');
  assert.equal((await fixture.manifest(checkout, 'private')).version, '1.0.1');
  assert.ok(
    readFileSync(`${checkout}/packages/plugin/CHANGELOG.md`, 'utf8').includes(
      fixture.changesetCommit,
    ),
    'the changelog must identify the real changeset commit, not the shallow boundary',
  );
  assert.equal(
    fixture.requests.length,
    requestCount,
    'full-history versioning must not fetch credentials',
  );
});

test('a Version Packages merge leaves no changesets and selects unpublished public versions', async (t) => {
  const fixture = await releaseFixture(t);
  const checkout = await fixture.clone(0);
  const pending = await fixture.changesets(checkout);
  assert.ok(
    pending.some((change) => change.releases.length > 0),
    'pending work selects version mode',
  );
  assertReleaseJobs(release);
  const versioned = await fixture.version(checkout);
  assert.equal(versioned.status, 0, versioned.stdout + versioned.stderr);
  assert.deepEqual(
    await fixture.changesets(checkout),
    [],
    'merged version files select publish planning',
  );
  const plan = await fixture.publishPlan(checkout);
  assert.deepEqual(
    plan
      .map(({ name, version, kind }) => ({ name, version, kind }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    [
      { name: '@eslint-sh/eslint-plugin', version: '1.0.1', kind: 'publish' },
      { name: 'eslint-sh', version: '1.0.1', kind: 'publish' },
    ],
  );
  for (const directory of ['plugin', 'facade']) {
    const dryRun = await fixture.dryRun(checkout, directory);
    assert.equal(dryRun.status, 0, dryRun.stdout + dryRun.stderr);
  }
  // A later serialized run queries the registry again rather than reusing the earlier publish plan.
  fixture.published('1.0.1');
  assert.deepEqual(await fixture.publishPlan(checkout), []);
  assert.ok(
    fixture.requests.every((request) => request.startsWith('GET ')),
    'no registry writes are allowed',
  );
  assert.deepEqual(
    [...new Set(fixture.requests.map((request) => decodeURIComponent(request)))].sort(),
    ['GET /@eslint-sh/eslint-plugin', 'GET /eslint-sh'],
    'release planning must query package metadata without bootstrapping a package manager',
  );
});

/** Every action must use a full commit SHA and version comment so a moved tag cannot change execution. */
function unpinnedUses(source) {
  return source
    .split('\n')
    .filter((line) => /^\s*(-\s+)?uses:/.test(line))
    .filter((line) => !/uses:\s*[\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+\s*$/.test(line));
}

for (const [file, source] of Object.entries({
  'ci.yml': read('.github/workflows/ci.yml'),
  'release.yml': workflow,
})) {
  test(`${file} pins every action to a commit SHA with its release version`, () => {
    assert.ok(/uses:/.test(source));
    assert.deepEqual(unpinnedUses(source), []);
  });
}

test('the pin check rejects tag refs, short SHAs and missing version comments', () => {
  const sha = 'a'.repeat(40);
  const fixture = [
    '      - uses: actions/checkout@v4',
    `      - uses: actions/checkout@${sha.slice(0, 7)} # v4.4.0`,
    `      - uses: actions/checkout@${sha}`,
    `      - uses: actions/checkout@${sha} # v4`,
    `      - uses: actions/checkout@${sha} # v4.4.0`,
  ].join('\n');
  assert.deepEqual(unpinnedUses(fixture), fixture.split('\n').slice(0, 4));
});

test('CI defaults its token to read-only contents', () => {
  assert.deepEqual(parse(read('.github/workflows/ci.yml')).permissions, { contents: 'read' });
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
 * Example packages under `examples/` are private demonstrations, never releases. Their real
 * peer ranges can cause unwanted version bumps in the Version Packages PR, so each example
 * must be in the config's `ignore` list.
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
 * Assembles supplied changesets with Changesets' own libraries, loaded through
 * `@changesets/cli` (which depends on them) so no git base branch is needed. Reads the real
 * workspace and `.changeset/config.json`. Callers supply either deliberate fixtures or real
 * pending changesets; an empty set is valid and must not imply any particular package bump.
 */
async function releasePlanFor(changesets) {
  const fromCli = createRequire(
    createRequire(import.meta.url).resolve('@changesets/cli/package.json'),
  );
  /** A Changesets package's module namespace, resolved from where `@changesets/cli` is installed. */
  const load = (name) => import(pathToFileURL(fromCli.resolve(name)).href);
  const repoRoot = fileURLToPath(new URL('..', import.meta.url));

  const { getPackages } = await load('@manypkg/get-packages');
  const packages = await getPackages(repoRoot);
  const { config, errors } = await (
    await load('@changesets/config')
  ).readConfig(repoRoot, packages);
  assert.equal(errors, undefined, `invalid .changeset/config.json: ${errors}`);
  return (await load('@changesets/assemble-release-plan')).assembleReleasePlan(
    changesets,
    packages,
    config,
    undefined,
  );
}

/** Names the plan bumps, ignoring entries Changesets lists with `type: none`. */
const bumpedBy = (plan) =>
  plan.releases.filter(({ type }) => type !== 'none').map(({ name }) => name);

/** A breaking plugin release exercises the examples' peer ranges even after real changesets are consumed. */
test('no examples/* package appears in the release plan with a version bump', async () => {
  const plan = await releasePlanFor([
    {
      id: 'example-peer-update',
      summary: 'Exercise the ignored examples when their plugin peer changes.',
      releases: [{ name: '@eslint-sh/eslint-plugin', type: 'major' }],
    },
  ]);

  const bumped = bumpedBy(plan);
  assert.ok(bumped.includes('@eslint-sh/eslint-plugin'), 'expected the plugin in the plan');
  for (const name of examplePackageNames) {
    assert.ok(!bumped.includes(name), `${name} must not be released: planned bumps are ${bumped}`);
  }
});

/** Real inputs must satisfy the same configuration rules as fixture plans, without requiring a release. */
test('repository pending changesets form a valid release plan, including an empty set', async () => {
  const fromCli = createRequire(
    createRequire(import.meta.url).resolve('@changesets/cli/package.json'),
  );
  const { readChangesets } = await import(pathToFileURL(fromCli.resolve('@changesets/read')).href);
  const pending = await readChangesets(fileURLToPath(new URL('..', import.meta.url)));
  assert.ok(!readdirSync(new URL('../packages', import.meta.url)).includes('ast-services'));
  await assert.doesNotReject(releasePlanFor(pending));
});

test('an already-versioned tree can have an empty release plan', async () => {
  assert.deepEqual(bumpedBy(await releasePlanFor([])), []);
});

/** Published packages may support more Node versions than contributor tools do. */
const SUPPORTED_NODE_RANGE = '^22.14.0 || >=24';
const rootManifest = () => JSON.parse(read('package.json'));

for (const [name, path] of [
  ['eslint-plugin', 'packages/eslint-plugin/package.json'],
  ['eslint-sh', 'packages/eslint-sh/package.json'],
]) {
  test(`${name} declares the published Node range`, () => {
    assert.deepEqual(JSON.parse(read(path)).engines, { node: SUPPORTED_NODE_RANGE });
  });
}

test('the contributor Node range is contained in the published range', () => {
  assert.ok(subset(rootManifest().engines.node, SUPPORTED_NODE_RANGE));
});

test('the contributor Node range is contained in every installed root tool range', () => {
  const root = rootManifest();
  for (const name of Object.keys(root.devDependencies)) {
    const manifest = JSON.parse(read(`node_modules/${name}/package.json`));
    if (manifest.engines?.node) {
      assert.ok(
        subset(root.engines.node, manifest.engines.node),
        `${name}: ${manifest.engines.node}`,
      );
    }
  }
});

test('.nvmrc pins the exact contributor Node floor', () => {
  assert.equal(read('.nvmrc').trim(), minVersion(rootManifest().engines.node)?.version);
});

/**
 * CI admits only the keys that control its read-only checks and execution bounds. Exact shapes
 * make new workflow authority or job behavior an explicit review decision instead of silent drift.
 */
function assertCIExecutionBounds(source) {
  const document = parse(source);
  assert.deepEqual(Object.keys(document).sort(), [
    'concurrency',
    'jobs',
    'name',
    'on',
    'permissions',
  ]);
  assert.deepEqual(document.on, { push: { branches: ['main'] }, pull_request: {} });
  assert.deepEqual(document.concurrency, {
    group: '${{ github.workflow }}-${{ github.event.pull_request.number || github.ref }}',
    'cancel-in-progress': "${{ github.event_name == 'pull_request' }}",
  });
  assert.deepEqual(Object.keys(document.jobs['build-check-test']).sort(), [
    'permissions',
    'runs-on',
    'steps',
    'timeout-minutes',
  ]);
  assert.equal(document.jobs['build-check-test']['timeout-minutes'], 35);
  assert.deepEqual(Object.keys(document.jobs['package-node-floor']).sort(), [
    'name',
    'permissions',
    'runs-on',
    'steps',
    'timeout-minutes',
  ]);
  assert.equal(document.jobs['package-node-floor']['timeout-minutes'], 3);
}

test('CI cancels only replaced pull-request runs and bounds every job', () => {
  assertCIExecutionBounds(read('.github/workflows/ci.yml'));
});

test('CI execution bounds reject unplanned workflow or job keys', () => {
  const original = read('.github/workflows/ci.yml');
  assert.doesNotThrow(() => assertCIExecutionBounds(original));
  for (const [name, changed] of [
    ['workflow key', original.replace('\njobs:\n', '\nenv:\n  EXTRA: value\njobs:\n')],
    [
      'build job key',
      original.replace('  build-check-test:\n', '  build-check-test:\n    environment: test\n'),
    ],
    [
      'package job key',
      original.replace('  package-node-floor:\n', '  package-node-floor:\n    environment: test\n'),
    ],
    ['push cancellation', original.replace("github.event_name == 'pull_request'", 'true')],
    ['build timeout', original.replace('    timeout-minutes: 35\n', '    timeout-minutes: 36\n')],
    ['package timeout', original.replace('    timeout-minutes: 3\n', '    timeout-minutes: 4\n')],
  ]) {
    assert.notEqual(changed, original, `${name} must change the fixture`);
    assert.throws(() => assertCIExecutionBounds(changed), undefined, name);
  }
});

test('consumer floor workflow rejects Node version bypasses', () => {
  const original = read('.github/workflows/ci.yml');
  const job = '  package-node-floor:\n';
  assert.doesNotThrow(() => assertConsumerNodeFloor(original));
  for (const [name, changed] of [
    ['matrix', original.replace(job, `${job}    strategy:\n      matrix:\n        node: [22]\n`)],
    ['job env', original.replace(job, `${job}    env:\n      NODE_VERSION: '22'\n`)],
    [
      'setup-node literal',
      original.replace('node-version: ${{ steps.floors.outputs.node }}', "node-version: '22'"),
    ],
    [
      'nvm install',
      original
        .replace(job, `${job}    # mutation\n`)
        .replace('      - id: floors', '      - run: nvm install 22\n      - id: floors'),
    ],
    [
      'step env',
      original.replace(
        '          NODE_FLOOR:',
        "          NODE_VERSION: '22'\n          NODE_FLOOR:",
      ),
    ],
    [
      'shell startup env',
      original.replace(
        '          NODE_FLOOR:',
        '          BASH_ENV: /tmp/hook\n          NODE_FLOOR:',
      ),
    ],
    [
      'path env on another step',
      original.replace(
        '      - id: floors\n',
        '      - id: floors\n        env:\n          PATH: /opt/other-node/bin\n',
      ),
    ],
    [
      'consumer before floor setup',
      original.replace(
        /( {6}- uses: actions\/setup-node@[^\n]+\n {8}with:\n {10}node-version: \$\{\{ steps\.floors\.outputs\.node \}\}\n)([\s\S]*)$/,
        '$2$1',
      ),
    ],
    ['workflow env', original.replace('\njobs:\n', '\nenv:\n  BASH_ENV: /tmp/hook\njobs:\n')],
    [
      'workflow defaults',
      original.replace(
        '\njobs:\n',
        '\ndefaults:\n  run:\n    shell: /tmp/other-shell {0}\njobs:\n',
      ),
    ],
  ]) {
    assert.notEqual(changed, original, `${name} must change the fixture`);
    assert.throws(() => assertConsumerNodeFloor(changed), undefined, name);
  }
});

test('consumer floor scripts reject invalid invocation before installing', () => {
  const run = (script, args, env = process.env) =>
    spawnSync(process.execPath, [fileURLToPath(new URL(script, import.meta.url)), ...args], {
      encoding: 'utf8',
      env,
    });
  const missing = run('./consumer-node-floor.mjs', []);
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /expected four arguments/i);
  const absent = run('./consumer-node-floor.mjs', [
    process.versions.node,
    '10.2.0',
    '/missing-plugin-dir',
    '/missing-umbrella-dir',
  ]);
  assert.notEqual(absent.status, 0);
  assert.match(absent.stderr, /tarball directory/i);
  const directory = mkdtempSync(join(tmpdir(), 'consumer-artifacts-'));
  try {
    const args = [process.versions.node, '10.2.0', directory, directory];
    const empty = run('./consumer-node-floor.mjs', args);
    assert.notEqual(empty.status, 0);
    assert.match(empty.stderr, /exactly one \.tgz file; found 0/);
    writeFileSync(join(directory, 'one.tgz'), '');
    writeFileSync(join(directory, 'two.tgz'), '');
    const multiple = run('./consumer-node-floor.mjs', args);
    assert.notEqual(multiple.status, 0);
    assert.match(multiple.stderr, /exactly one \.tgz file; found 2/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  const noOutput = { ...process.env };
  delete noOutput.GITHUB_OUTPUT;
  const floors = run('./package-floors.mjs', [], noOutput);
  assert.notEqual(floors.status, 0);
  assert.match(floors.stderr, /GITHUB_OUTPUT.*required/i);
});

/** The consumer job has a closed command surface so a new Node installation path needs review. */
function assertConsumerNodeFloor(source) {
  assertCIExecutionBounds(source);
  const workflow = parse(source);
  const job = workflow.jobs['package-node-floor'];
  assert.equal(job.name, 'package-node-floor');
  assert.equal(job['runs-on'], 'ubuntu-latest');
  for (const key of ['strategy', 'matrix', 'container', 'services', 'env', 'defaults']) {
    assert.equal(job[key], undefined, `job must not set ${key}`);
  }
  const setup = job.steps.filter((step) => step.uses?.startsWith('actions/setup-node@'));
  assert.equal(setup.length, 2);
  assert.deepEqual(setup[0].with, { 'node-version-file': '.nvmrc', cache: 'pnpm' });
  assert.deepEqual(setup[1].with, { 'node-version': '${{ steps.floors.outputs.node }}' });
  const floor = job.steps.find((step) => step.id === 'floors');
  assert.equal(floor.run, 'node scripts/package-floors.mjs');
  assert.ok(job.steps.indexOf(setup[0]) < job.steps.indexOf(floor));
  assert.ok(job.steps.indexOf(floor) < job.steps.indexOf(setup[1]));
  const consumer = job.steps.find((step) =>
    step.run?.startsWith('node scripts/consumer-node-floor.mjs'),
  );
  // The consumer must run on the floor Node, so it follows the second setup-node step.
  assert.ok(job.steps.indexOf(setup[1]) < job.steps.indexOf(consumer));
  // Only these commands can run; changing the job's execution surface requires updating this contract.
  const allowedRuns = [
    'pnpm install --frozen-lockfile',
    'pnpm build',
    'mkdir -p "$RUNNER_TEMP/packs/plugin" "$RUNNER_TEMP/packs/umbrella"\npnpm --filter @eslint-sh/eslint-plugin pack --pack-destination "$RUNNER_TEMP/packs/plugin"\npnpm --filter eslint-sh pack --pack-destination "$RUNNER_TEMP/packs/umbrella"\n',
    'node scripts/package-floors.mjs',
    'node scripts/consumer-node-floor.mjs "$NODE_FLOOR" "$ESLINT_FLOOR" "$RUNNER_TEMP/packs/plugin" "$RUNNER_TEMP/packs/umbrella"',
  ];
  assert.deepEqual(
    job.steps.filter((step) => step.run).map((step) => step.run),
    allowedRuns,
  );
  assert.deepEqual(
    job.steps.filter((step) => step.uses).map((step) => step.uses.split('@')[0]),
    ['actions/checkout', 'pnpm/action-setup', 'actions/setup-node', 'actions/setup-node'],
  );
  for (const step of job.steps) {
    if (step.uses?.startsWith('actions/checkout@')) {
      assert.deepEqual(step.with, { 'persist-credentials': false });
    } else if (!step.uses?.startsWith('actions/setup-node@')) {
      assert.equal(step.with, undefined);
    }
    for (const key of Object.keys(step)) {
      assert.ok(
        ['name', 'id', 'uses', 'with', 'run', 'env'].includes(key),
        `unexpected step key ${key}`,
      );
    }
    if (step.uses)
      assert.match(
        step.uses,
        /^(?:actions\/checkout|pnpm\/action-setup|actions\/setup-node)@[a-f0-9]+$/,
      );
    // Environment is closed too: variables such as PATH or BASH_ENV could otherwise select a
    // different Node without changing any allowed command. Only the consumer receives the floors.
    if (step === consumer) {
      assert.deepEqual(step.env, {
        NODE_FLOOR: '${{ steps.floors.outputs.node }}',
        ESLINT_FLOOR: '${{ steps.floors.outputs.eslint }}',
      });
    } else {
      assert.equal(step.env, undefined, 'only the consumer step may set env');
    }
  }
}

test('consumer floor CI obtains Node from the package manifests without a hard-coded version', () => {
  assertConsumerNodeFloor(read('.github/workflows/ci.yml'));
});

test('the published Node range is contained in the ESLint peer engine range', () => {
  const require = createRequire(new URL('../packages/eslint-plugin/package.json', import.meta.url));
  const eslintEngines = JSON.parse(readFileSync(require.resolve('eslint/package.json'), 'utf8'))
    .engines.node;
  assert.ok(subset(SUPPORTED_NODE_RANGE, eslintEngines));
});

test('the eslint-sh README states the same Node range', () => {
  const readme = read('packages/eslint-sh/README.md');
  const installation = readme.split('## Installation')[1]?.split('\n## ')[0] ?? '';
  assert.ok(installation.includes(`\`${SUPPORTED_NODE_RANGE}\``), 'README must quote the range');
  assert.match(installation, /Node\.js 22\.14 or later/);
  assert.match(installation, /Node\.js 24 or later/);
});

/** Every release entry point must reject stable versions before any version/tag/publish action. */
test('0.x gates are unconditional in CI and before every Changesets release action', () => {
  const ci = parse(read('.github/workflows/ci.yml'));
  assert.deepEqual(ci.on.push.branches, ['main']);
  assert.deepEqual(ci.on.pull_request, {});
  const gate = 'pnpm check:release-series';
  for (const [name, job, action] of [
    ['CI', ci.jobs['build-check-test'], undefined],
    ...Object.entries(release.jobs).map(([name, job]) => [name, job, `changesets/action/${name}`]),
  ]) {
    const index = job.steps.findIndex((step) => step.run === gate);
    assert.ok(index >= 0, `${name} must run both release-series gates`);
    assert.equal(job.steps[index].if, undefined);
    assert.equal(job.steps[index]['continue-on-error'], undefined);
    if (action) assert.ok(index < job.steps.indexOf(actionStep(job, action)));
  }
  const scripts = JSON.parse(read('package.json')).scripts;
  assert.equal(
    scripts['check:release-series'],
    'node scripts/check-release-series.mjs changesets && node scripts/check-release-series.mjs versions',
  );
  assert.match(scripts.release, /^pnpm check:release-series &&/);
  assert.match(scripts['version-packages'], /^pnpm check:release-series && changeset version$/);
  assert.equal(
    actionStep(release.jobs.version, 'changesets/action/version').with.script,
    'pnpm version-packages',
  );
});

/** Filesystem fixtures assert CLI exit codes and diagnostics without publishing or credentials. */
async function seriesFixture(
  t,
  { version = '0.8.0', bump = 'minor', nested = false, privatePackage = false } = {},
) {
  const { mkdir, mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const scratch = fileURLToPath(new URL('../scratch/', import.meta.url));
  await mkdir(scratch, { recursive: true });
  const root = await mkdtemp(join(scratch, 'release-series-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = nested ? 'packages/plugin/syntax/analyze' : 'packages/plugin';
  await mkdir(join(root, directory), { recursive: true });
  await mkdir(join(root, '.changeset'));
  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({ name: 'fixture', private: true, workspaces: ['packages/*'] }),
  );
  await writeFile(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n');
  await writeFile(
    join(root, directory, 'package.json'),
    JSON.stringify({ name: 'fixture-plugin', version, private: privatePackage }),
  );
  await writeFile(
    join(root, '.changeset/config.json'),
    JSON.stringify({ baseBranch: 'main', changelog: false, access: 'public', commit: false }),
  );
  await writeFile(
    join(root, '.changeset/change.md'),
    nested
      ? '---\n---\n\nNo workspace release.\n'
      : `---\n"fixture-plugin": ${bump}\n---\n\nA major change in prose is not a major bump.\n`,
  );
  return (mode) =>
    spawnSync(
      process.execPath,
      [fileURLToPath(new URL('./check-release-series.mjs', import.meta.url)), mode],
      { cwd: root, encoding: 'utf8' },
    );
}

/** Both failures must explain owner control and must offer no bypass. */
function assertSeriesFailure(result) {
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /stays in the 0\.x series until the owner declares the shape stable/);
  assert.match(result.stderr, /no override flag/i);
}

test('G1 rejects a major changeset and G2 rejects its real Changesets 1.0.0 plan', async (t) => {
  const run = await seriesFixture(t, { bump: 'major' });
  assertSeriesFailure(run('changesets'));
  const plan = run('versions');
  assertSeriesFailure(plan);
  assert.match(plan.stderr, /1\.0\.0/);
});

for (const version of ['1.0.0', '2.3.4', '1.0.0-rc.1', 'invalid']) {
  test(`G2 rejects a public manifest at ${version}`, async (t) => {
    const run = await seriesFixture(t, { version });
    assertSeriesFailure(run('versions'));
  });
}

test('G2 discovers nested public manifests outside workspace globs', async (t) => {
  const run = await seriesFixture(t, { version: '1.0.0', nested: true });
  assertSeriesFailure(run('versions'));
});

test('0.x with a minor changeset passes both gates', async (t) => {
  const run = await seriesFixture(t);
  for (const mode of ['changesets', 'versions']) {
    const result = run(mode);
    assert.equal(result.status, 0, result.stdout + result.stderr);
  }
});

test('private nested API-report manifests do not become publishable packages', async (t) => {
  const run = await seriesFixture(t, { version: '1.0.0', nested: true, privatePackage: true });
  const result = run('versions');
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('G1 rejects major intent even for a private package', async (t) => {
  const run = await seriesFixture(t, { bump: 'major', privatePackage: true });
  assertSeriesFailure(run('changesets'));
});

/**
 * Lifecycle snapshots own their Git history: an ancestor checkout cannot supply a missing
 * main ref or changeset eligibility. Optional retained receipts preserve exact CLI inputs,
 * process exits and fixture identities for investigating a failed gate.
 */
function lifecycleFixture(t, { version = '0.8.0', bump = 'minor' } = {}) {
  const parent = process.env.RELEASE_GATE_TEST_EVIDENCE ?? tmpdir();
  mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(join(parent, 'release-lifecycle-'));
  if (!process.env.RELEASE_GATE_TEST_EVIDENCE) {
    t.after(() => rmSync(root, { recursive: true, force: true }));
  }
  const fromCli = createRequire(
    createRequire(import.meta.url).resolve('@changesets/cli/package.json'),
  );
  const cli = fromCli.resolve('@changesets/cli/bin.js');
  let receipt = 0;
  const json = (path, value) => writeFileSync(join(root, path), JSON.stringify(value, null, 2));
  /** Record the actual process result before an assertion can fail. */
  const command = (executable, args, cwd = root, env = process.env) => {
    const result = spawnSync(executable, args, { cwd, env, encoding: 'utf8' });
    json(`receipt-${receipt++}.json`, {
      executable,
      args,
      cwd,
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
    });
    return result;
  };
  const git = (args, cwd = root) => {
    const result = command('git', args, cwd);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    return result.stdout.trim();
  };
  mkdirSync(join(root, 'packages/a'), { recursive: true });
  mkdirSync(join(root, '.changeset'));
  json('package.json', { name: 'lifecycle-root', private: true, workspaces: ['packages/*'] });
  writeFileSync(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n');
  json('packages/a/package.json', { name: 'review-a', version });
  json('.changeset/config.json', {
    baseBranch: 'main',
    changelog: false,
    access: 'public',
    commit: false,
    privatePackages: { version: true, tag: false },
  });
  writeFileSync(join(root, '.gitignore'), 'receipt-*.json\noracle*.json\ncheckout/\n');
  git(['init', '-b', 'main']);
  git(['config', 'user.name', 'Mike North']);
  git(['config', 'user.email', 'michael.l.north@gmail.com']);
  const commit = (message) => {
    git(['add', '.']);
    git(['-c', 'core.hooksPath=/dev/null', 'commit', '-m', message]);
  };
  commit('Initial package snapshot');
  git(['checkout', '-b', 'feature']);
  if (bump !== null) {
    writeFileSync(
      join(root, '.changeset/change.md'),
      `---\n"review-a": ${bump}\n---\n\nA major change in prose is not intent.\n`,
    );
    commit('Pending release');
  }
  /** Invoke the installed CLI; every version operation is confined to this disposable tree. */
  const changeset = (args, cwd = root) => command(process.execPath, [cli, ...args], cwd);
  const gate = (mode, cwd = root, env = process.env) =>
    command(
      process.execPath,
      [fileURLToPath(new URL('./check-release-series.mjs', import.meta.url)), mode],
      cwd,
      env,
    );
  return { root, json, git, commit, changeset, gate, fromCli };
}

test('G2 accepts a real shallow detached 0.x PR snapshot without main', (t) => {
  const f = lifecycleFixture(t);
  const checkout = join(f.root, 'checkout');
  f.git(['clone', '--depth=1', '--no-local', pathToFileURL(f.root).href, checkout]);
  f.git(['checkout', '--detach'], checkout);
  assert.equal(f.git(['rev-parse', '--is-shallow-repository'], checkout), 'true');
  assert.equal(f.git(['branch', '--list', 'main'], checkout), '');
  const cli = f.changeset(['status', '--output', 'oracle-plan.json'], checkout);
  assert.notEqual(cli.status, 0, 'status eligibility requires main even for a safe snapshot');
  const result = f.gate('versions', checkout);
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('G2 accepts a real 0.8.1 Version Packages snapshot after CLI consumes changesets', (t) => {
  const f = lifecycleFixture(t, { bump: 'patch' });
  const oracle = f.changeset(['status', '--output', 'oracle-before.json']);
  assert.equal(oracle.status, 0, oracle.stdout + oracle.stderr);
  assert.equal(
    JSON.parse(readFileSync(join(f.root, 'oracle-before.json'))).releases[0].newVersion,
    '0.8.1',
  );
  assert.equal(f.gate('versions').status, 0);
  const version = f.changeset(['version']);
  assert.equal(version.status, 0, version.stdout + version.stderr);
  assert.equal(JSON.parse(readFileSync(join(f.root, 'packages/a/package.json'))).version, '0.8.1');
  assert.deepEqual(
    readdirSync(join(f.root, '.changeset')).filter((name) => name.endsWith('.md')),
    [],
  );
  f.commit('Version Packages');
  const eligibility = f.changeset(['status', '--output', 'oracle-after.json']);
  assert.notEqual(eligibility.status, 0, 'consumed changesets no longer prove change eligibility');
  const result = f.gate('versions');
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('G1 accepts changeset add --empty output and exact empty frontmatter bytes', async (t) => {
  const f = lifecycleFixture(t, { bump: null });
  const add = f.changeset(['add', '--empty']);
  assert.equal(add.status, 0, add.stdout + add.stderr);
  const names = readdirSync(join(f.root, '.changeset')).filter((name) => name.endsWith('.md'));
  assert.equal(names.length, 1);
  const path = join(f.root, '.changeset', names[0]);
  const generated = readFileSync(path, 'utf8');
  const { parseChangesetFile } = await import(
    pathToFileURL(f.fromCli.resolve('@changesets/parse')).href
  );
  // CLI auto-formatting depends on formatter discovery in the fixture's location. Both its
  // actual output and the compact reviewer input must represent the same empty declaration.
  assert.deepEqual(parseChangesetFile(generated).releases, []);
  const oracle = f.changeset(['status', '--output', 'oracle-empty.json']);
  assert.equal(oracle.status, 0, oracle.stdout + oracle.stderr);
  assert.deepEqual(JSON.parse(readFileSync(join(f.root, 'oracle-empty.json'))).releases, []);
  const result = f.gate('changesets');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  writeFileSync(path, '---\n---\n');
  const exact = f.gate('changesets');
  assert.equal(exact.status, 0, exact.stdout + exact.stderr);
});

for (const version of ['0.8.0-rc..1', '0.8.0-01']) {
  test(`G2 rejects malformed SemVer ${version} even with an empty real CLI plan`, (t) => {
    const f = lifecycleFixture(t, { version, bump: null });
    assert.equal(f.fromCli('semver').valid(version), null);
    const oracle = f.changeset(['status', '--output', 'oracle-invalid.json']);
    assert.equal(oracle.status, 0, oracle.stdout + oracle.stderr);
    assert.deepEqual(JSON.parse(readFileSync(join(f.root, 'oracle-invalid.json'))).releases, []);
    const result = f.gate('versions');
    assertSeriesFailure(result);
    assert.match(result.stderr, /invalid version/);
  });
}

for (const [label, contents, valid, major] of [
  ['empty mapping', '---\n{}\n---\n', true, false],
  ['CRLF empty', '---\r\n---\r\n', true, false],
  ['flow mapping', '---\n{ "review-a": minor }\n---\n\nmajor in prose', true, false],
  ['quoted major', '---\n"review-a": "major"\n---\n', true, true],
  ['missing frontmatter', 'major\n', false, false],
  ['invalid YAML', '---\n"review-a": [\n---\n', false, false],
  ['sequence frontmatter', '---\n- major\n---\n', false, false],
  ['scalar frontmatter', '---\nmajor\n---\n', false, false],
  ['invalid bump', '---\n"review-a": invalid\n---\n', false, false],
]) {
  test(`G1 follows supported Changesets syntax for ${label}`, async (t) => {
    const f = lifecycleFixture(t, { bump: null });
    const { parseChangesetFile } = await import(
      pathToFileURL(f.fromCli.resolve('@changesets/parse')).href
    );
    if (valid) assert.doesNotThrow(() => parseChangesetFile(contents));
    else assert.throws(() => parseChangesetFile(contents));
    writeFileSync(join(f.root, '.changeset/change.md'), contents);
    const result = f.gate('changesets');
    if (!valid || major) assertSeriesFailure(result);
    else assert.equal(result.status, 0, result.stdout + result.stderr);
  });
}

for (const group of ['fixed', 'linked', 'dependency']) {
  test(`G2 preserves real CLI ${group} planning`, (t) => {
    const f = lifecycleFixture(t);
    mkdirSync(join(f.root, 'packages/b'));
    f.json('packages/b/package.json', {
      name: 'review-b',
      version: group === 'fixed' ? '0.8.0' : '0.4.2',
      ...(group === 'dependency' ? { dependencies: { 'review-a': 'workspace:^0.8.0' } } : {}),
    });
    if (group !== 'dependency') {
      const config = JSON.parse(readFileSync(join(f.root, '.changeset/config.json')));
      f.json('.changeset/config.json', { ...config, [group]: [['review-a', 'review-b']] });
      writeFileSync(
        join(f.root, '.changeset/second.md'),
        '---\n"review-b": patch\n---\n\nRelease the linked member.\n',
      );
    }
    const oracle = f.changeset(['status', '--output', 'oracle-group.json']);
    assert.equal(oracle.status, 0, oracle.stdout + oracle.stderr);
    const planned = JSON.parse(readFileSync(join(f.root, 'oracle-group.json'))).releases;
    assert.equal(planned.find((r) => r.name === 'review-a').newVersion, '0.9.0');
    assert.equal(
      planned.find((r) => r.name === 'review-b').newVersion,
      group === 'dependency' ? '0.4.3' : '0.9.0',
    );
    const result = f.gate('versions');
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });
}

for (const [label, path, contents] of [
  ['missing config', '.changeset/config.json', null],
  ['missing root', 'package.json', null],
  ['missing packages', 'packages', null],
  ['missing changesets', '.changeset', null],
  ['malformed manifest', 'packages/a/package.json', '{'],
  ['malformed config', '.changeset/config.json', '{'],
  ['invalid config', '.changeset/config.json', '{"access":"invalid"}'],
  ['unknown package', '.changeset/change.md', '---\n"absent": minor\n---\n'],
]) {
  test(`G2 refuses ${label} with owner policy`, (t) => {
    const f = lifecycleFixture(t);
    if (contents === null) rmSync(join(f.root, path), { recursive: true, force: true });
    else writeFileSync(join(f.root, path), contents);
    if (label === 'invalid config') assert.notEqual(f.changeset(['status']).status, 0);
    assertSeriesFailure(f.gate('versions'));
  });
}

for (const [label, fault] of [
  ['process exit', "console.error('planning fault 23'); process.exit(23);"],
  ['malformed output', "console.log('not a plan'); process.exit(0);"],
  ['missing releases', "console.log('{}'); process.exit(0);"],
]) {
  test(`G2 refuses planner ${label} with owner policy`, (t) => {
    const f = lifecycleFixture(t, { bump: null });
    const gate = fileURLToPath(new URL('./check-release-series.mjs', import.meta.url));
    const preload = join(f.root, 'fault.cjs');
    writeFileSync(preload, `if (process.argv[1] !== ${JSON.stringify(gate)}) { ${fault} }\n`);
    assertSeriesFailure(
      f.gate('versions', f.root, { ...process.env, NODE_OPTIONS: `--require ${preload}` }),
    );
  });
}

test('G2 accepts full valid 0.x prerelease/build SemVer and private metadata without versions', (t) => {
  const f = lifecycleFixture(t, { version: '0.8.0-rc.1+build.01', bump: null });
  mkdirSync(join(f.root, 'packages/a/syntax'), { recursive: true });
  f.json('packages/a/syntax/package.json', { name: 'metadata', private: true });
  const result = f.gate('versions');
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

for (const version of ['v0.8.0', ' 0.8.0', '0.8.0 ', '0.08.0', '0.8.0-rc.01', '0.8.0+build..1']) {
  test(`G2 refuses non-SemVer manifest spelling ${JSON.stringify(version)}`, (t) => {
    const f = lifecycleFixture(t, { version, bump: null });
    assertSeriesFailure(f.gate('versions'));
  });
}

/**
 * Only the provider declares a minor release. An out-of-range workspace dependent must be
 * evaluated from the CLI's computed version, independently of explicit changeset intent.
 * Fixed/linked groups can align old versions and release types, so their full plans matter.
 */
function dependentPlanFixture(
  t,
  { group, dependencyKind, dependentVersion = '0.3.0', privateDependent = false },
) {
  const f = lifecycleFixture(t);
  mkdirSync(join(f.root, 'packages/b'));
  f.json('packages/b/package.json', {
    name: 'review-b',
    version: dependentVersion,
    private: privateDependent,
    [dependencyKind]: { 'review-a': 'workspace:^0.8.0' },
  });
  if (group !== 'plain') {
    const config = JSON.parse(readFileSync(join(f.root, '.changeset/config.json')));
    f.json('.changeset/config.json', { ...config, [group]: [['review-a', 'review-b']] });
  }
  f.commit('Dependent workspace snapshot');
  const oracle = f.changeset(['status', '--output', 'oracle-dependent-plan.json']);
  assert.equal(oracle.status, 0, oracle.stdout + oracle.stderr);
  const plan = JSON.parse(readFileSync(join(f.root, 'oracle-dependent-plan.json')));
  assert.deepEqual(
    plan.changesets.flatMap(({ releases }) => releases),
    [{ name: 'review-a', type: 'minor' }],
  );
  const intent = f.gate('changesets');
  const versions = f.gate('versions');
  f.json('oracle-dependent-outcomes.json', {
    group,
    dependencyKind,
    dependentVersion,
    privateDependent,
    plan,
    intent: { status: intent.status, stdout: intent.stdout, stderr: intent.stderr },
    versions: { status: versions.status, stdout: versions.stdout, stderr: versions.stderr },
  });
  assert.equal(intent.status, 0, intent.stdout + intent.stderr);
  return { ...f, plan, versions };
}

for (const group of ['plain', 'fixed', 'linked']) {
  for (const dependencyKind of ['dependencies', 'peerDependencies']) {
    test(`G2 follows the real ${group} ${dependencyKind} inferred 0.x dependent plan`, (t) => {
      const { plan, versions } = dependentPlanFixture(t, { group, dependencyKind });
      const provider = plan.releases.find(({ name }) => name === 'review-a');
      const dependent = plan.releases.find(({ name }) => name === 'review-b');
      assert.deepEqual(
        { name: provider.name, type: provider.type, newVersion: provider.newVersion },
        { name: 'review-a', type: 'minor', newVersion: '0.9.0' },
      );
      assert.deepEqual(
        { name: dependent.name, type: dependent.type, newVersion: dependent.newVersion },
        {
          name: 'review-b',
          type: group === 'plain' ? 'patch' : 'minor',
          newVersion: group === 'plain' ? '0.3.1' : '0.9.0',
        },
      );
      assert.deepEqual(dependent.changesets, [], 'the dependent bump is inferred, not declared');
      assert.equal(versions.status, 0, versions.stdout + versions.stderr);
    });
  }
}

for (const group of ['plain', 'fixed', 'linked']) {
  test(`G2 rejects the real ${group} planned private stable dependent by name`, (t) => {
    const { plan, versions } = dependentPlanFixture(t, {
      group,
      dependencyKind: 'peerDependencies',
      dependentVersion: '1.0.0',
      privateDependent: true,
    });
    const dependent = plan.releases.find(({ name }) => name === 'review-b');
    assert.deepEqual(
      { name: dependent.name, type: dependent.type, newVersion: dependent.newVersion },
      {
        name: 'review-b',
        type: group === 'plain' ? 'patch' : 'minor',
        newVersion: group === 'plain' ? '1.0.1' : '1.1.0',
      },
    );
    assert.deepEqual(dependent.changesets, [], 'the private dependent release is inferred');
    if (group !== 'plain') {
      const provider = plan.releases.find(({ name }) => name === 'review-a');
      assert.equal(provider.newVersion, '1.1.0');
      // Preserve CLI order: a failure at the provider must not hide the forbidden dependent.
      assert.deepEqual(
        plan.releases.map(({ name }) => name),
        ['review-a', 'review-b'],
      );
      assert.match(versions.stderr, /review-a: forbidden or invalid version "1\.1\.0"/);
    }
    assertSeriesFailure(versions);
    assert.match(versions.stderr, /review-b: forbidden or invalid version "1\.(?:0\.1|1\.0)"/);
  });
}

test('G2 still accepts private stable manifest metadata with no planned release', (t) => {
  const f = lifecycleFixture(t, { bump: null });
  mkdirSync(join(f.root, 'packages/b'));
  f.json('packages/b/package.json', {
    name: 'review-b',
    version: '1.0.0',
    private: true,
    peerDependencies: { 'review-a': 'workspace:^0.8.0' },
  });
  f.commit('Private metadata snapshot');
  f.git(['branch', 'metadata-base']);
  const config = JSON.parse(readFileSync(join(f.root, '.changeset/config.json')));
  f.json('.changeset/config.json', { ...config, baseBranch: 'metadata-base' });
  const oracle = f.changeset(['status', '--output', 'oracle-private-metadata.json']);
  assert.equal(oracle.status, 0, oracle.stdout + oracle.stderr);
  const plan = JSON.parse(readFileSync(join(f.root, 'oracle-private-metadata.json')));
  assert.deepEqual(plan.releases, []);
  const intent = f.gate('changesets');
  const versions = f.gate('versions');
  f.json('oracle-dependent-outcomes.json', {
    group: 'metadata-only',
    plan,
    intent: { status: intent.status, stderr: intent.stderr },
    versions: { status: versions.status, stderr: versions.stderr },
  });
  assert.equal(intent.status, 0, intent.stdout + intent.stderr);
  assert.equal(versions.status, 0, versions.stdout + versions.stderr);
});
