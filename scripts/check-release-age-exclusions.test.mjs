import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parse } from 'yaml';
import { checkReleaseAgeExclusions } from './check-release-age-exclusions.mjs';

const now = Date.parse('2026-11-30T00:45:00Z');
const old = '2026-11-29T00:45:00.000Z';
const recent = '2026-11-29T17:32:00.000Z';

function packument(time, versions = Object.fromEntries(Object.keys(time).map((key) => [key, {}]))) {
  return Response.json({ time, versions });
}

async function check(source, options = {}) {
  const info = [];
  const errors = [];
  const requests = [];
  const { fetchRegistry = () => packument({ '1.2.3': old }), ...settings } = options;
  const status = await checkReleaseAgeExclusions(source, {
    now,
    registry: 'https://registry.npmjs.org/',
    githubActions: false,
    ...settings,
    fetchRegistry: (url, request) => {
      requests.push(url.href);
      return fetchRegistry(url, request);
    },
    stdout: (message) => info.push(message),
    stderr: (message) => errors.push(message),
  });
  return { status, info, errors, requests };
}

test('a pin at the default age expires and reports its YAML line and publish time', async () => {
  const result = await check(
    '# 🐚 日本語 e\u0301\r\nminimumReleaseAgeExclude:\r\n  - "shell-tool@1.2.3" # temporary\r\n',
    { githubActions: true },
  );
  assert.equal(result.status, 1);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /^::error file=pnpm-workspace.yaml,line=3::/u);
  assert.match(result.errors[0], /shell-tool@1\.2\.3/u);
  assert.ok(result.errors[0].includes(old));
  assert.match(result.errors[0], /remove this line/iu);
});

test('a fresh pin passes at the default age', async () => {
  const result = await check('minimumReleaseAgeExclude: [shell-tool@1.2.3]', {
    fetchRegistry: () => packument({ '1.2.3': recent }),
  });
  assert.equal(result.status, 0);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.requests, ['https://registry.npmjs.org/shell-tool']);
});

test('bare names and globs are informational and require no registry lookup', async () => {
  const names = ['sh-ast', '@eslint-sh/example', '@eslint-sh/*', 'shell-*'];
  const result = await check(`minimumReleaseAgeExclude: ${JSON.stringify(names)}`);
  assert.equal(result.status, 0);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.requests, []);
  assert.equal(result.info.length, names.length);
  for (const [index, entry] of names.entries()) {
    assert.ok(result.info[index].includes(entry));
  }
});

test('version selectors other than exact pins fail with their YAML lines', async () => {
  const selectors = ['shell-tool@^1.2', 'shell-tool@latest', '@eslint-sh/example@1.2.3 || ^2'];
  const source = ['minimumReleaseAgeExclude:', ...selectors.map((entry) => `  - "${entry}"`)].join(
    '\n',
  );
  const result = await check(source, { githubActions: true });
  assert.equal(result.status, 1);
  assert.deepEqual(result.info, []);
  assert.deepEqual(result.requests, []);
  assert.equal(result.errors.length, selectors.length);
  for (const [index, entry] of selectors.entries()) {
    assert.ok(
      result.errors[index].startsWith(`::error file=pnpm-workspace.yaml,line=${index + 2}::`),
    );
    assert.ok(result.errors[index].includes(entry));
    assert.match(result.errors[index], /exact version/u);
  }
});

test('v-prefixed exact pins use the canonical npm version', async () => {
  const result = await check('minimumReleaseAgeExclude: [shell-tool@v1.2.3]');
  assert.equal(result.status, 1);
  assert.deepEqual(result.info, []);
  assert.deepEqual(result.requests, ['https://registry.npmjs.org/shell-tool']);
  assert.match(result.errors[0], /shell-tool@1\.2\.3 .*Remove this entry/u);
});

test('a custom minimum release age in minutes controls expiration', async () => {
  const result = await check(
    'minimumReleaseAge: 432\nminimumReleaseAgeExclude: [shell-tool@1.2.3]',
    {
      fetchRegistry: () => packument({ '1.2.3': recent }),
    },
  );
  assert.equal(result.status, 1);
  assert.match(result.errors[0], /^pnpm-workspace\.yaml:2: .*432 minutes/u);
});

test('a quoted numeric minimum release age controls expiration', async () => {
  const source = 'minimumReleaseAge: "43200"\nminimumReleaseAgeExclude: [shell-tool@1.2.3]';
  const underThreshold = await check(source);
  assert.equal(underThreshold.status, 0);
  assert.deepEqual(underThreshold.requests, ['https://registry.npmjs.org/shell-tool']);

  const atThreshold = await check(source, {
    fetchRegistry: () => packument({ '1.2.3': '2026-10-31T00:45:00Z' }),
  });
  assert.equal(atThreshold.status, 1);
  assert.match(atThreshold.errors[0], /minimum age 43200 minutes/u);
});

test('indented workspace keys, next-line values, and indented flow lists are read', async () => {
  for (const [source, line] of [
    ['  minimumReleaseAge: 432\n  minimumReleaseAgeExclude:\n    - shell-tool@1.2.3\n', 3],
    ['minimumReleaseAge:\n  432\nminimumReleaseAgeExclude:\n  -\n    shell-tool@1.2.3\n', 5],
    ['minimumReleaseAge: 432\nminimumReleaseAgeExclude:\n  [\n    shell-tool@1.2.3\n  ]\n', 4],
  ]) {
    const result = await check(source, {
      fetchRegistry: () => packument({ '1.2.3': recent }),
      githubActions: true,
    });
    assert.equal(result.status, 1);
    assert.ok(result.errors[0].startsWith(`::error file=pnpm-workspace.yaml,line=${line}::`));
    assert.match(result.errors[0], /Expired release-age exclusion.*minimum age 432 minutes/u);
  }
});

test('a pin absent from both registry maps passes as unpublished', async () => {
  const result = await check('minimumReleaseAgeExclude: [shell-tool@1.2.4]');
  assert.equal(result.status, 0);
  assert.deepEqual(result.errors, []);
});

test('a registry version with no publish time fails', async () => {
  const result = await check('minimumReleaseAgeExclude: [shell-tool@1.2.3]', {
    fetchRegistry: () => packument({}, { '1.2.3': {} }),
  });
  assert.equal(result.status, 1);
  assert.match(result.errors[0], /missing publish time for shell-tool@1\.2\.3/u);
});

test('scoped pins query the configured registry and detect expired prereleases', async () => {
  const result = await check('minimumReleaseAgeExclude: ["@eslint-sh/example@1.2.3-rc.1"]', {
    registry: 'https://mirror.example/npm',
    fetchRegistry: () => packument({ '1.2.3-rc.1': old }),
  });
  assert.equal(result.status, 1);
  assert.deepEqual(result.requests, ['https://mirror.example/npm/%40eslint-sh%2Fexample']);
  assert.match(result.errors[0], /@eslint-sh\/example@1\.2\.3-rc\.1/u);
});

test('a union reports expired pins and preserves versions that still need the exclusion', async () => {
  const source = 'minimumReleaseAgeExclude:\n  - "shell-tool@1.2.3 || 1.2.4"';
  const mixed = await check(source, {
    fetchRegistry: () => packument({ '1.2.3': old, '1.2.4': recent }),
  });
  assert.equal(mixed.status, 1);
  assert.equal(mixed.requests.length, 1);
  assert.match(mixed.errors[0], /remove 1\.2\.3 from this line.*keep shell-tool@1\.2\.4/iu);

  const expired = await check(source, {
    fetchRegistry: () => packument({ '1.2.3': old, '1.2.4': old }),
  });
  assert.equal(expired.status, 1);
  assert.match(expired.errors[0], /shell-tool@1\.2\.3.*shell-tool@1\.2\.4.*remove this line/iu);
});

test('an expired pin in an inline list identifies the entry to remove', async () => {
  const result = await check('minimumReleaseAgeExclude: [shell-tool@1.2.3, other-tool]');
  assert.equal(result.status, 1);
  assert.match(result.errors[0], /Remove this entry from the list/u);
});

test('every registry status other than 200 fails with the package and line', async () => {
  for (const response of [
    new Response('<h1>Not Found</h1>', { status: 404, headers: { 'content-type': 'text/html' } }),
    Response.json({ error: 'Not found' }, { status: 404 }),
    Response.json({ time: {}, versions: {} }, { status: 206 }),
    new Response(null, { status: 302, headers: { location: 'https://mirror.example/shell-tool' } }),
    new Response(null, { status: 503 }),
  ]) {
    const result = await check('minimumReleaseAgeExclude:\n  - shell-tool@1.2.3', {
      fetchRegistry: () => response,
    });
    assert.equal(result.status, 1);
    assert.match(result.errors[0], /^pnpm-workspace\.yaml:2: .*shell-tool/u);
    assert.ok(result.errors[0].includes(`HTTP ${response.status}`));
  }
});

test('registry requests surface redirect responses', async () => {
  const result = await check('minimumReleaseAgeExclude: [shell-tool@1.2.3]', {
    fetchRegistry: (_url, request) =>
      request.redirect === 'manual' ? new Response(null, { status: 302 }) : packument({}),
  });
  assert.equal(result.status, 1);
  assert.match(result.errors[0], /HTTP 302/u);
});

test('registry network and malformed metadata errors fail with the package and line', async () => {
  for (const [fetchRegistry, reason] of [
    [() => Promise.reject(new Error('network unavailable')), 'network unavailable'],
    [() => Response.json({}), 'missing publish times'],
    [() => Response.json({ time: {}, versions: 'broken' }), 'invalid versions'],
    [() => Response.json({ time: {}, versions: [] }), 'invalid versions'],
    [() => Response.json({ time: {} }), 'invalid versions'],
  ]) {
    const result = await check('minimumReleaseAgeExclude:\n  - shell-tool@1.2.3', {
      fetchRegistry,
    });
    assert.equal(result.status, 1);
    assert.match(result.errors[0], /^pnpm-workspace\.yaml:2: .*shell-tool/u);
    assert.ok(result.errors[0].includes(reason));
  }
});

test('publish timestamps require a valid calendar date and explicit time zone', async () => {
  for (const published of [
    'invalid',
    '2026-11-29T00:45:00.000',
    '2026-11-31T00:45:00.000Z',
    '2026-02-29T00:45:00Z',
    '2026-11-29T24:00:00Z',
  ]) {
    const result = await check('minimumReleaseAgeExclude: [shell-tool@1.2.3]', {
      fetchRegistry: () => packument({ '1.2.3': published }),
    });
    assert.equal(result.status, 1);
    assert.match(result.errors[0], /invalid publish time for shell-tool@1\.2\.3/u, published);
  }
});

test('publish timestamps use explicit offsets and accept leap days', async () => {
  for (const published of [
    '2026-11-28T19:45:00-05:00',
    '2026-11-29T02:15:00+0130',
    '2024-02-29T12:00:00Z',
  ]) {
    const result = await check('minimumReleaseAgeExclude: [shell-tool@1.2.3]', {
      fetchRegistry: () => packument({ '1.2.3': published }),
    });
    assert.equal(result.status, 1);
    assert.match(result.errors[0], /Expired release-age exclusion/u, published);
    assert.ok(result.errors[0].includes(published));
  }
});

test('a workspace without exclusions passes without a registry lookup', async () => {
  for (const source of ["packages: ['packages/*']\n", 'minimumReleaseAgeExclude:\n']) {
    const result = await check(source);
    assert.equal(result.status, 0);
    assert.deepEqual(result.requests, []);
    assert.deepEqual(result.errors, []);
  }
});

test('the main CI job runs the release-age check unconditionally after installing dependencies', () => {
  const workflow = parse(
    readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8'),
  );
  const steps = workflow.jobs['build-check-test'].steps;
  const install = steps.findIndex((step) => step.run === 'pnpm install --frozen-lockfile');
  const check = steps.findIndex((step) => step.run === 'pnpm check:release-age');
  assert.ok(install >= 0 && install < check);
  assert.deepEqual(steps[check], { run: 'pnpm check:release-age' });
});
