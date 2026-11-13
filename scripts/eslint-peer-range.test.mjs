/**
 * The ESLint version each published package is developed and tested against must sit inside
 * the ESLint peer range that package promises to consumers. The peer floor is `^10.2.0`
 * because ESLint 10.2.0 is the first release that enforces rule `meta.languages` (earlier 10.x
 * releases silently ignore the key), and if the dev/test dependency could drop below it, the
 * development dependency would fall outside the supported range. The packed-install test
 * in `packages/eslint-sh/test/eslint-peer-floor.test.ts` exercises the exact floor.
 *
 * Keeping the two packages' peer ranges identical to each other is a separate concern,
 * enforced by the `eslint` peer version group in `.syncpackrc.json` (`pnpm check:syncpack`).
 *
 * @see https://github.com/npm/node-semver#caret-ranges-123-025-004
 * @see https://docs.npmjs.com/cli/v11/configuring-npm/package-json#peerdependencies
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

/** The workspace directories of the packages that publish an `eslint` peer dependency. */
const PUBLISHED_PACKAGES = ['eslint-plugin', 'eslint-sh'];

/**
 * Parses a caret range over a plain `MAJOR.MINOR.PATCH` with `MAJOR >= 1`, the only shape
 * these manifests use. Any other shape throws, so a change of range style fails loudly
 * instead of being compared with the wrong semantics.
 *
 * @param {string} range
 * @returns {[number, number, number]} the range's inclusive lower bound; the exclusive upper
 *   bound is the next major
 */
function parseCaretRange(range) {
  const match = /^\^(\d+)\.(\d+)\.(\d+)$/.exec(range);
  if (!match) throw new Error(`unsupported range shape ${JSON.stringify(range)}`);
  const floor = /** @type {[number, number, number]} */ (match.slice(1).map(Number));
  if (floor[0] === 0) throw new Error(`0.x caret ranges are not supported: ${range}`);
  return floor;
}

/**
 * Whether a plain `MAJOR.MINOR.PATCH` release falls inside a caret range: same major, and at
 * or above the range's floor.
 *
 * @param {string} version
 * @param {string} range
 */
function versionSatisfiesCaret(version, range) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) throw new Error(`unsupported version shape ${JSON.stringify(version)}`);
  const [major, minor, patch] = match.slice(1).map(Number);
  const [floorMajor, floorMinor, floorPatch] = parseCaretRange(range);
  if (major !== floorMajor) return false;
  if (minor !== floorMinor) return minor > floorMinor;
  return patch >= floorPatch;
}

/**
 * Whether every version a caret range admits is also admitted by another caret range. Both
 * ranges end at the next major, so this holds exactly when the inner floor satisfies the outer.
 *
 * @param {string} inner
 * @param {string} outer
 */
function caretRangeWithin(inner, outer) {
  return versionSatisfiesCaret(parseCaretRange(inner).join('.'), outer);
}

test('caret satisfaction follows the node-semver caret definition', () => {
  // ^10.2.0 := >=10.2.0 <11.0.0
  assert.equal(versionSatisfiesCaret('10.2.0', '^10.2.0'), true);
  assert.equal(versionSatisfiesCaret('10.7.0', '^10.2.0'), true);
  assert.equal(versionSatisfiesCaret('10.2.1', '^10.2.0'), true);
  assert.equal(versionSatisfiesCaret('10.1.9', '^10.2.0'), false);
  assert.equal(versionSatisfiesCaret('10.0.0', '^10.2.0'), false);
  assert.equal(versionSatisfiesCaret('11.0.0', '^10.2.0'), false);
  assert.equal(versionSatisfiesCaret('9.39.5', '^10.2.0'), false);
});

test('caret containment rejects a dev range whose floor is below the peer floor', () => {
  assert.equal(caretRangeWithin('^10.7.0', '^10.2.0'), true);
  assert.equal(caretRangeWithin('^10.2.0', '^10.2.0'), true);
  assert.equal(caretRangeWithin('^10.0.0', '^10.2.0'), false);
  assert.equal(caretRangeWithin('^11.0.0', '^10.2.0'), false);
});

test('range shapes this check cannot reason about are rejected rather than misread', () => {
  assert.throws(() => parseCaretRange('>=10.2.0'), /unsupported range shape/);
  assert.throws(() => parseCaretRange('^10'), /unsupported range shape/);
  assert.throws(() => parseCaretRange('^0.7.2'), /0\.x caret ranges/);
  assert.throws(() => versionSatisfiesCaret('10.3.0-rc.1', '^10.2.0'), /unsupported version/);
});

/**
 * Reads a package's declared `eslint` range from one dependency field, asserting it is present
 * so a missing key fails as a named manifest problem in every test that reads it, rather than
 * as a range-shape error from the parser.
 *
 * @param {Record<string, unknown>} manifest
 * @param {'peerDependencies' | 'devDependencies'} field
 * @param {string} directory
 * @returns {string}
 */
function eslintRange(manifest, field, directory) {
  const range = /** @type {Record<string, unknown> | undefined} */ (manifest[field])?.eslint;
  assert.equal(typeof range, 'string', `${directory} is missing ${field}.eslint`);
  return /** @type {string} */ (range);
}

for (const directory of PUBLISHED_PACKAGES) {
  const manifestUrl = new URL(`../packages/${directory}/package.json`, import.meta.url);
  const manifest = JSON.parse(readFileSync(manifestUrl, 'utf8'));

  test(`${directory} declares an eslint peer range of ^10.2.0, the first meta.languages release`, () => {
    assert.equal(eslintRange(manifest, 'peerDependencies', directory), '^10.2.0');
  });

  test(`${directory}'s eslint devDependency stays inside its eslint peer range`, () => {
    const peerRange = eslintRange(manifest, 'peerDependencies', directory);
    const devRange = eslintRange(manifest, 'devDependencies', directory);
    assert.ok(
      caretRangeWithin(devRange, peerRange),
      `devDependencies.eslint ${devRange} admits versions outside peerDependencies.eslint ${peerRange}`,
    );
  });

  test(`${directory} is tested against an installed eslint inside its eslint peer range`, () => {
    const peerRange = eslintRange(manifest, 'peerDependencies', directory);
    const requireFromPackage = createRequire(fileURLToPath(manifestUrl));
    const { version } = requireFromPackage('eslint/package.json');
    assert.ok(
      versionSatisfiesCaret(version, peerRange),
      `installed eslint ${version} does not satisfy peerDependencies.eslint ${peerRange}`,
    );
  });
}
