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

/**
 * The inputs `changesets/action` v2 documents. v2 renamed several v1 inputs and ignores unknown
 * ones, so a leftover v1 name (`publish`, `commit`, `title`, `branch`) would silently stop doing
 * anything. This list is the `inputs` of the action's `action.yml` at the pinned release.
 *
 * @see https://github.com/changesets/action/blob/v2.1.2/action.yml
 */
const CHANGESETS_ACTION_INPUTS = [
  'github-token',
  'publish-script',
  'version-script',
  'commit-message',
  'pr-title',
  'pr-draft',
  'pr-base-branch',
  'create-github-releases',
  'push-git-tags',
  'push-with-git-cli',
  'cwd',
];

/** Input names given in the step's `with:` block, in order. */
function stepInputs(step) {
  const block = step.match(/\n\s+with:\n((?:\s{10,}[\w-]+:.*\n?)+)/)?.[1] ?? '';
  return [...block.matchAll(/^\s+([\w-]+):/gm)].map((match) => match[1]);
}

/**
 * The publish command, the token and provenance must belong to the Changesets step. v2 reads a
 * custom token only from its `github-token` input, never from a `GITHUB_TOKEN` environment
 * variable, and only the inputs it documents.
 */
function assertChangesetsConfiguration(step) {
  assert.match(step, /publish-script:\s*pnpm release/);
  assert.match(step, /github-token:\s*\$\{\{ secrets\.GITHUB_TOKEN \}\}/);
  assert.match(step, /NPM_CONFIG_PROVENANCE:\s*true/);
  assert.doesNotMatch(step, /^\s+GITHUB_TOKEN:/m);
  for (const input of stepInputs(step)) {
    assert.ok(
      CHANGESETS_ACTION_INPUTS.includes(input),
      `${input} is not a changesets/action input`,
    );
  }
}

const setupNode = actionStep(workflow, 'actions/setup-node');
const changesets = actionStep(workflow, 'changesets/action');

// Each required setting appears only in the following step for its adversarial case.
for (const setting of [
  'publish-script: pnpm release',
  'github-token: ${{ secrets.GITHUB_TOKEN }}',
  'NPM_CONFIG_PROVENANCE: true',
]) {
  test(`Changesets rejects ${setting.split(':')[0]} supplied only by a later step`, () => {
    const fixture = `steps:
      - uses: changesets/action@v2
        with:
          publish-script: pnpm release
          github-token: \${{ secrets.GITHUB_TOKEN }}
        env:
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

test('Changesets rejects v1 input names and a GITHUB_TOKEN variable that v2 ignores', () => {
  const v2Step = actionStep(
    `steps:
      - uses: changesets/action@v2
        with:
          publish-script: pnpm release
          github-token: \${{ secrets.GITHUB_TOKEN }}
        env:
          NPM_CONFIG_PROVENANCE: true
`,
    'changesets/action',
  );
  assert.doesNotThrow(() => assertChangesetsConfiguration(v2Step));
  assert.throws(() => assertChangesetsConfiguration(v2Step.replace('publish-script:', 'publish:')));
  assert.throws(() =>
    assertChangesetsConfiguration(
      v2Step.replace('env:', 'env:\n          GITHUB_TOKEN: \${{ secrets.GITHUB_TOKEN }}'),
    ),
  );
  assert.throws(() =>
    assertChangesetsConfiguration(v2Step.replace('with:', 'with:\n          commitMode: git-cli')),
  );
});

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

/**
 * Issue #222. Every `uses:` names a full 40-character commit SHA with the release it was taken
 * from as a trailing `# vX.Y.Z` comment, so a moved tag cannot change what runs. Returns the
 * offending lines; empty means every action is pinned.
 */
function unpinnedUses(source) {
  return source
    .split('\n')
    .filter((line) => /^\s*(-\s+)?uses:/.test(line))
    .filter((line) => !/uses:\s*[\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+\s*$/.test(line));
}

/** Top-level `permissions:` block of a workflow, as text (`{}` when written inline as empty). */
function workflowPermissions(source) {
  const match = /^permissions:(.*)\n((?: {2}.*\n)*)/m.exec(source);
  return match ? `${match[1].trim()}\n${match[2]}`.trim() : undefined;
}

/** Each job's source text keyed by job id, splitting `jobs:` at its two-space-indented keys. */
function jobs(source) {
  const body = source.split(/^jobs:\n/m)[1] ?? '';
  return Object.fromEntries(
    body
      .split(/^(?= {2}[\w-]+:\s*$)/m)
      .filter((chunk) => chunk.trim())
      .map((chunk) => [chunk.match(/^ {2}([\w-]+):/)[1], chunk]),
  );
}

const workflows = {
  'ci.yml': read('.github/workflows/ci.yml'),
  'release.yml': workflow,
};

for (const [file, source] of Object.entries(workflows)) {
  test(`${file} pins every action to a commit SHA with its release version`, () => {
    assert.ok(/uses:/.test(source), `${file} must use at least one action`);
    assert.deepEqual(unpinnedUses(source), []);
  });
}

test('the pin check rejects tag refs, short SHAs and SHAs without a version comment', () => {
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

test('ci.yml defaults its token to read-only contents', () => {
  assert.equal(workflowPermissions(workflows['ci.yml']), 'contents: read');
});

test('release.yml grants nothing at the workflow level and id-token only to the publishing job', () => {
  assert.equal(workflowPermissions(workflow), '{}');
  const releaseJobs = jobs(workflow);
  assert.deepEqual(Object.keys(releaseJobs), ['release']);
  for (const [id, job] of Object.entries(releaseJobs)) {
    const publishes =
      /- uses: changesets\/action@/.test(job) && /publish-script:\s*pnpm release/.test(job);
    assert.equal(/id-token:\s*write/.test(job), publishes, `${id}: id-token iff it publishes`);
  }
  const release = releaseJobs.release;
  assert.match(release, /^ {4}environment: npm-publish$/m);
  for (const permission of ['contents: write', 'pull-requests: write', 'id-token: write']) {
    assert.match(release, new RegExp(`^ {6}${permission}$`, 'm'));
  }
});

test('the permission checks see workflow-level grants and a non-publishing id-token', () => {
  const widened = 'on: push\npermissions:\n  id-token: write\njobs:\n  release:\n';
  assert.equal(workflowPermissions(widened), 'id-token: write');
  const extraJob = `${workflow}  lint:\n    permissions:\n      id-token: write\n    steps: []\n`;
  const lint = jobs(extraJob).lint;
  assert.ok(lint, 'the extra job is parsed');
  assert.match(lint, /id-token:\s*write/);
  assert.doesNotMatch(lint, /changesets\/action/);
});

test('the release job restores no dependency cache', () => {
  assert.doesNotMatch(setupNode, /^\s*cache:/m);
  assert.doesNotMatch(workflow, /actions\/cache@|cache-dependency-path/);
  assert.match(
    actionStep(
      '- uses: actions/setup-node@x\n        with:\n          cache: pnpm\n',
      'actions/setup-node',
    ),
    /^\s*cache:/m,
  );
});

test('the release checkout does not persist the token; changesets/action supplies its own', () => {
  assert.match(actionStep(workflow, 'actions/checkout'), /persist-credentials:\s*false/);
  assert.doesNotMatch(changesets, /setupGitUser:\s*false/);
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
 * Assembles the release plan for `changesets` with Changesets' own libraries, loaded through
 * `@changesets/cli` (which depends on them) so no git base branch is needed. Reads the real
 * workspace and `.changeset/config.json`; only the changesets are supplied by the caller.
 */
async function releasePlanFor(readChangesets) {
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
  const changesets = await readChangesets(repoRoot, load);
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

/** The pending changesets bump the plugin, and the example pack depends on it through its peer range. */
test('no examples/* package appears in the release plan with a version bump', async () => {
  const plan = await releasePlanFor(async (root, load) =>
    (await load('@changesets/read')).readChangesets(root),
  );

  const bumped = bumpedBy(plan);
  assert.ok(bumped.includes('@eslint-sh/eslint-plugin'), 'expected the plugin in the plan');
  for (const name of examplePackageNames) {
    assert.ok(!bumped.includes(name), `${name} must not be released: planned bumps are ${bumped}`);
  }
});

/**
 * `@eslint-sh/ast-services` is private and shares the release plan: its changesets bump its
 * version and changelog but it is never tagged or published. Changesets v3 stopped versioning
 * private packages unless `privatePackages` opts in, so without that setting a changeset naming
 * it would be silently dropped from the plan.
 */
test('a changeset for the private ast-services package still versions it', async () => {
  const manifest = JSON.parse(read('packages/ast-services/package.json'));
  assert.equal(manifest.private, true, 'this test is about a private workspace package');
  const plan = await releasePlanFor(async () => [
    {
      id: 'probe',
      summary: 'probe',
      releases: [{ name: manifest.name, type: 'patch' }],
    },
  ]);

  assert.deepEqual(bumpedBy(plan), [manifest.name]);
});

/**
 * The Node range every published package promises in `engines.node`. Its floor is the version
 * `.nvmrc` pins for CI, so the oldest supported Node is the one the suite runs on. It is no
 * wider than what ESLint 10, the peer, declares (`^20.19.0 || ^22.13.0 || >=24`): Node 23 is
 * left out as ESLint leaves it out, and Node 20 is left out because it is past end of life.
 *
 * @see https://docs.npmjs.com/cli/v11/configuring-npm/package-json#engines
 */
const SUPPORTED_NODE_RANGE = '^22.13.0 || >=24';

/**
 * Parses the one range shape `SUPPORTED_NODE_RANGE` uses, `^MAJOR.MINOR.PATCH || >=MAJOR`, into
 * the floor of the caret part and the major the open part starts at. Any other shape throws, so
 * a change of range style fails loudly instead of being checked with the wrong reading.
 *
 * @param {string} range
 * @returns {{ floor: [number, number, number], openFrom: number }}
 */
function parseNodeRange(range) {
  const match = /^\^(\d+)\.(\d+)\.(\d+) \|\| >=(\d+)$/.exec(range);
  if (!match) throw new Error(`unsupported engines.node shape ${JSON.stringify(range)}`);
  const [major, minor, patch, openFrom] = match.slice(1).map(Number);
  if (openFrom <= major) throw new Error(`open bound must start above the caret major: ${range}`);
  return { floor: [major, minor, patch], openFrom };
}

/** The `MAJOR.MINOR.PATCH` that `.nvmrc` pins (an optional leading `v` is allowed). */
function parseNvmrc(text) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)\s*$/.exec(text);
  if (!match) throw new Error(`.nvmrc must pin an exact version, got ${JSON.stringify(text)}`);
  return match.slice(1).map(Number);
}

test('parseNodeRange reads the supported shape and rejects others', () => {
  assert.deepEqual(parseNodeRange('^22.13.0 || >=24'), { floor: [22, 13, 0], openFrom: 24 });
  assert.throws(() => parseNodeRange('>=22.13.0'), /unsupported engines.node shape/);
  assert.throws(() => parseNodeRange('^22.13.0'), /unsupported engines.node shape/);
  assert.throws(() => parseNodeRange('^22.13.0 || >=22'), /open bound must start above/);
  assert.deepEqual(parseNvmrc('22.13.0\n'), [22, 13, 0]);
  assert.throws(() => parseNvmrc('22\n'), /exact version/);
});

for (const directory of ['eslint-plugin', 'eslint-sh']) {
  test(`${directory} declares the supported Node range in engines`, () => {
    const manifest = JSON.parse(read(`packages/${directory}/package.json`));
    assert.deepEqual(manifest.engines, { node: SUPPORTED_NODE_RANGE });
  });
}

test('the engines floor is the Node version CI pins in .nvmrc', () => {
  const { floor } = parseNodeRange(SUPPORTED_NODE_RANGE);
  assert.deepEqual(parseNvmrc(read('.nvmrc')), floor);
  // The workspace's own floor (which pnpm enforces with engine-strict) must match too.
  const root = JSON.parse(read('package.json'));
  assert.equal(root.engines.node, `>=${floor.join('.')}`);
});

test('the engines range is no wider than the ESLint peer supports', () => {
  const { floor, openFrom } = parseNodeRange(SUPPORTED_NODE_RANGE);
  const require = createRequire(new URL('../packages/eslint-plugin/package.json', import.meta.url));
  const eslintEngines = JSON.parse(readFileSync(require.resolve('eslint/package.json'), 'utf8'))
    .engines.node;
  const eslintRanges = eslintEngines.split('||').map((part) => part.trim());
  // Our caret part must lie inside ESLint's caret part for the same major…
  const sameMajor = eslintRanges
    .map((part) => /^\^(\d+)\.(\d+)\.(\d+)$/.exec(part)?.slice(1).map(Number))
    .find((parsed) => parsed?.[0] === floor[0]);
  assert.ok(sameMajor, `ESLint ${eslintEngines} has no ^${floor[0]} range`);
  assert.ok(
    floor[1] > sameMajor[1] || (floor[1] === sameMajor[1] && floor[2] >= sameMajor[2]),
    `floor ${floor.join('.')} is below ESLint's ${sameMajor.join('.')}`,
  );
  // …and our open part must start no lower than ESLint's.
  const eslintOpen = eslintRanges.map((part) => /^>=(\d+)$/.exec(part)?.[1]).find(Boolean);
  assert.ok(
    eslintOpen && openFrom >= Number(eslintOpen),
    `open bound >=${openFrom} vs ${eslintEngines}`,
  );
});

test('the eslint-sh README states the same Node range', () => {
  const { floor, openFrom } = parseNodeRange(SUPPORTED_NODE_RANGE);
  const readme = read('packages/eslint-sh/README.md');
  const installation = readme.split('## Installation')[1]?.split('\n## ')[0] ?? '';
  assert.ok(installation.includes(`\`${SUPPORTED_NODE_RANGE}\``), 'README must quote the range');
  assert.match(installation, new RegExp(`Node\\.js ${floor[0]}\\.${floor[1]} or later`));
  assert.match(installation, new RegExp(`Node\\.js ${openFrom} or later`));
});
