/**
 * Stable package shape is an owner decision. These independent checks reject major intent
 * and stable manifests/plans, including hand-edited versions after changesets are consumed.
 * Neither gate has an override; Changesets remains the oracle for dependency-driven bumps.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { parse } from 'yaml';

/** Every failure carries the policy, including malformed input that cannot be proven safe. */
const policy =
  'This project stays in the 0.x series until the owner declares the shape stable. There is no override flag.';
const root = process.cwd();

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
    !/^0\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)
  ) {
    throw new Error(`${identity}: forbidden or invalid version ${JSON.stringify(version)}`);
  }
}

/** Parse only frontmatter, so release prose cannot masquerade as a bump declaration. */
function checkChangesets() {
  for (const path of files(join(root, '.changeset'))) {
    if (!path.endsWith('.md') || path.endsWith('/README.md')) continue;
    const text = readFileSync(path, 'utf8');
    const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
    if (!header) throw new Error(`${path}: missing changeset frontmatter`);
    for (const [name, bump] of Object.entries(parse(header[1]) ?? {})) {
      if (bump === 'major') throw new Error(`${path}: ${name} declares a major bump`);
    }
  }
}

/**
 * All source package manifests are checked recursively, including subpath metadata outside
 * pnpm's workspace glob. Examples are development consumers, not release artifacts.
 */
function checkVersions() {
  const publicNames = new Set();
  const manifests = [join(root, 'package.json'), ...files(join(root, 'packages'))];
  for (const path of manifests.filter((path) => path.endsWith('/package.json'))) {
    const manifest = JSON.parse(readFileSync(path, 'utf8'));
    if (manifest.private === true) continue;
    assertZero(manifest.version, path);
    publicNames.add(manifest.name);
  }
  // The installed CLI computes exactly the plan used by versioning, including fixed/linked
  // groups and dependency propagation. Its temporary output stays inside the checked tree.
  const temporary = mkdtempSync(join(root, '.release-series-'));
  try {
    const output = join(temporary, 'plan.json');
    const require = createRequire(import.meta.url);
    const result = spawnSync(
      process.execPath,
      [require.resolve('@changesets/cli/bin.js'), 'status', '--output', output],
      { cwd: root, encoding: 'utf8' },
    );
    if (result.error) throw result.error;
    if (result.status !== 0)
      throw new Error(`Changesets planning failed: ${result.stdout}${result.stderr}`);
    const plan = JSON.parse(readFileSync(output, 'utf8'));
    if (!Array.isArray(plan.releases)) throw new Error('Changesets returned no release plan');
    for (const release of plan.releases) {
      if (publicNames.has(release.name)) assertZero(release.newVersion, release.name);
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

try {
  const [mode, ...extra] = process.argv.slice(2);
  if (extra.length || !['changesets', 'versions'].includes(mode))
    throw new Error('Expected changesets or versions');
  if (mode === 'changesets') checkChangesets();
  else checkVersions();
} catch (error) {
  console.error(`${error.message}\n${policy}`);
  process.exitCode = 1;
}
