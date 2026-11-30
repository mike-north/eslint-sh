import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parse } from 'yaml';
import { checkReleaseAgeExclusions } from './check-release-age-exclusions.mjs';

const now = Date.parse('2026-11-30T00:45:00Z');
const old = '2026-11-29T00:45:00.000Z';
const recent = '2026-11-29T17:32:00.000Z';

async function check(source, options = {}) {
  const info = [];
  const errors = [];
  const requests = [];
  const { fetchRegistry = () => Response.json({ time: { '1.2.3': old } }), ...settings } = options;
  const status = await checkReleaseAgeExclusions(source, {
    now,
    registry: 'https://registry.npmjs.org/',
    githubActions: false,
    ...settings,
    fetchRegistry: (url) => {
      requests.push(url.href);
      return fetchRegistry();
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
    fetchRegistry: () => Response.json({ time: { '1.2.3': recent } }),
  });
  assert.equal(result.status, 0);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.requests, ['https://registry.npmjs.org/shell-tool']);
});

test('bare names, globs, and ranges are informational and require no registry lookup', async () => {
  const result = await check('minimumReleaseAgeExclude: [shell-tool, "@eslint-sh/*", dep@^1.2.3]');
  assert.equal(result.status, 0);
  assert.deepEqual(result.requests, []);
  assert.equal(result.info.length, 3);
  for (const [index, entry] of ['shell-tool', '@eslint-sh/*', 'dep@^1.2.3'].entries()) {
    assert.ok(result.info[index].includes(entry));
  }
});

test('a custom minimum release age in minutes controls expiration', async () => {
  const result = await check(
    'minimumReleaseAge: 432\nminimumReleaseAgeExclude: [shell-tool@1.2.3]',
    {
      fetchRegistry: () => Response.json({ time: { '1.2.3': recent } }),
    },
  );
  assert.equal(result.status, 1);
  assert.match(result.errors[0], /^pnpm-workspace\.yaml:2: .*432 minutes/u);
});

test('an unpublished version and an unpublished package both pass', async () => {
  const source = 'minimumReleaseAgeExclude: [shell-tool@1.2.4]';
  for (const fetchRegistry of [
    () => Response.json({ time: { '1.2.3': old } }),
    () => new Response(null, { status: 404 }),
  ]) {
    const result = await check(source, { fetchRegistry });
    assert.equal(result.status, 0);
    assert.deepEqual(result.errors, []);
  }
});

test('scoped pins query the configured registry and detect expired prereleases', async () => {
  const result = await check('minimumReleaseAgeExclude: ["@eslint-sh/example@1.2.3-rc.1"]', {
    registry: 'https://mirror.example/npm',
    fetchRegistry: () => Response.json({ time: { '1.2.3-rc.1': old } }),
  });
  assert.equal(result.status, 1);
  assert.deepEqual(result.requests, ['https://mirror.example/npm/%40eslint-sh%2Fexample']);
  assert.match(result.errors[0], /@eslint-sh\/example@1\.2\.3-rc\.1/u);
});

test('a union reports expired pins and preserves versions that still need the exclusion', async () => {
  const source = 'minimumReleaseAgeExclude:\n  - "shell-tool@1.2.3 || 1.2.4"';
  const mixed = await check(source, {
    fetchRegistry: () => Response.json({ time: { '1.2.3': old, '1.2.4': recent } }),
  });
  assert.equal(mixed.status, 1);
  assert.equal(mixed.requests.length, 1);
  assert.match(mixed.errors[0], /remove 1\.2\.3 from this line.*keep shell-tool@1\.2\.4/iu);

  const expired = await check(source, {
    fetchRegistry: () => Response.json({ time: { '1.2.3': old, '1.2.4': old } }),
  });
  assert.equal(expired.status, 1);
  assert.match(expired.errors[0], /shell-tool@1\.2\.3.*shell-tool@1\.2\.4.*remove this line/iu);
});

test('an expired pin in an inline list identifies the entry to remove', async () => {
  const result = await check('minimumReleaseAgeExclude: [shell-tool@1.2.3, other-tool]');
  assert.equal(result.status, 1);
  assert.match(result.errors[0], /Remove this entry from the list/u);
});

test('registry HTTP, network, and invalid metadata errors fail with the package and line', async () => {
  for (const [fetchRegistry, reason] of [
    [() => new Response(null, { status: 503 }), 'HTTP 503'],
    [() => Promise.reject(new Error('network unavailable')), 'network unavailable'],
    [() => Response.json({ time: { '1.2.3': 'invalid' } }), 'invalid publish time'],
    [() => Response.json({ versions: { '1.2.3': {} }, time: {} }), 'invalid publish time'],
    [() => Response.json({}), 'missing publish times'],
  ]) {
    const result = await check('minimumReleaseAgeExclude:\n  - shell-tool@1.2.3', {
      fetchRegistry,
    });
    assert.equal(result.status, 1);
    assert.match(result.errors[0], /^pnpm-workspace\.yaml:2: .*shell-tool/u);
    assert.ok(result.errors[0].includes(reason));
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
