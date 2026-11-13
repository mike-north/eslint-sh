/** Derives the common published Node and ESLint peer floors for consumer validation. */
import { appendFileSync, readFileSync } from 'node:fs';
import { minVersion } from 'semver';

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
