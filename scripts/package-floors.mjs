/**
 * Derives common published Node and ESLint floors for CI's external consumer check.
 * CI invokes this on contributor Node before switching to the packages' wider, lower floor;
 * the consumer then runs outside the workspace so contributor tools cannot mask incompatibility.
 * CI supplies GITHUB_OUTPUT, which is required for passing the floors to subsequent steps.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { minVersion } from 'semver';

if (!process.env.GITHUB_OUTPUT) throw new Error('GITHUB_OUTPUT is required');

const manifests = ['eslint-plugin', 'eslint-sh'].map((name) =>
  JSON.parse(readFileSync(new URL(`../packages/${name}/package.json`, import.meta.url), 'utf8')),
);
for (const [key, range] of [
  ['node', (manifest) => manifest.engines.node],
  ['eslint', (manifest) => manifest.peerDependencies.eslint],
]) {
  const floors = manifests.map((manifest) => minVersion(range(manifest))?.version);
  if (!floors[0] || floors.some((floor) => floor !== floors[0])) {
    throw new Error(`Published packages disagree on ${key} floor: ${floors.join(', ')}`);
  }
  appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${floors[0]}\n`);
}
