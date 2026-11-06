/**
 * Stable package shape is an owner decision. These independent checks reject major intent
 * and stable manifests/plans, including hand-edited versions after changesets are consumed.
 * Neither gate has an override; Changesets remains the oracle for dependency-driven bumps.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Every failure carries the policy, including malformed input that cannot be proven safe. */
const policy =
  'This project stays in the 0.x series until the owner declares the shape stable. There is no override flag.';
const root = process.cwd();

/** Use the installed CLI's parser and SemVer contracts, keeping their versions aligned. */
const fromCli = createRequire(
  createRequire(import.meta.url).resolve('@changesets/cli/package.json'),
);
const semver = fromCli('semver');

/** Walk source directories, never installed dependencies, generated output, or Git internals. */
function* files(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (['node_modules', '.git', 'dist', 'temp'].includes(entry.name)) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else if (entry.isFile()) yield path;
  }
}

/** Fail closed on unknown versions; even stable-series prereleases require owner approval. */
function assertZero(version, identity) {
  if (
    typeof version !== 'string' ||
    !semver.valid(version) ||
    semver.major(version) !== 0 ||
    !version.startsWith('0.') ||
    version.trim() !== version
  ) {
    throw new Error(`${identity}: forbidden or invalid version ${JSON.stringify(version)}`);
  }
}

/** Parse only frontmatter, so release prose cannot masquerade as a bump declaration. */
async function checkChangesets() {
  const { parseChangesetFile } = await import(
    pathToFileURL(fromCli.resolve('@changesets/parse')).href
  );
  for (const path of files(join(root, '.changeset'))) {
    if (!path.endsWith('.md') || path.endsWith('/README.md')) continue;
    const text = readFileSync(path, 'utf8');
    const { releases } = parseChangesetFile(text);
    for (const { name, type } of releases) {
      if (type === 'major') throw new Error(`${path}: ${name} declares a major bump`);
    }
  }
}

/**
 * All source package manifests are checked recursively, including subpath metadata outside
 * pnpm's workspace glob. Examples are development consumers, not release artifacts.
 */
function checkVersions() {
  const manifests = [join(root, 'package.json'), ...files(join(root, 'packages'))];
  for (const path of manifests.filter((path) => path.endsWith('/package.json'))) {
    const manifest = JSON.parse(readFileSync(path, 'utf8'));
    if (manifest.private === true) continue;
    assertZero(manifest.version, path);
  }
  // Planning is separate from status's Git-diff eligibility policy: shallow PR checkouts
  // and consumed-changeset Version PRs still have valid plans. A child isolates planning
  // failures and transports only the actual installed Changesets plan, never a fallback.
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL('./release-series-plan.mjs', import.meta.url))],
    { cwd: root, encoding: 'utf8' },
  );
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`Changesets planning failed: ${result.stdout}${result.stderr}`);
  const plan = JSON.parse(result.stdout);
  if (!Array.isArray(plan.releases)) throw new Error('Changesets returned no release plan');
  // Private manifest metadata is exempt above, but every actual planned version is subject
  // to the owner policy. Inspect the full plan so a forbidden provider cannot hide its
  // forbidden dependents; preserve Changesets' order while identifying every failure by name.
  const forbidden = [];
  for (const release of plan.releases) {
    try {
      assertZero(release.newVersion, release.name);
    } catch (error) {
      forbidden.push(error.message);
    }
  }
  if (forbidden.length) throw new Error(forbidden.join('\n'));
}

try {
  const [mode, ...extra] = process.argv.slice(2);
  if (extra.length || !['changesets', 'versions'].includes(mode))
    throw new Error('Expected changesets or versions');
  if (mode === 'changesets') await checkChangesets();
  else checkVersions();
} catch (error) {
  console.error(`${error.message}\n${policy}`);
  process.exitCode = 1;
}
