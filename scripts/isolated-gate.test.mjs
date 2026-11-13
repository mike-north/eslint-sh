/** Tests the isolation contract without running the contributor gate. */
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  assertIsolatedAncestors,
  normalizeEnvironment,
  parseArguments,
  warnIfDirty,
} from './isolated-gate.mjs';

test('rejects every resolution marker in an ancestor and accepts a clean tree', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gate-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const parent = join(root, 'parent');
  const target = join(parent, 'child');
  mkdirSync(target, { recursive: true });
  assert.doesNotThrow(() => assertIsolatedAncestors(target));
  for (const marker of ['node_modules', 'package.json', 'tsconfig.json', 'pnpm-workspace.yaml']) {
    const path = join(parent, marker);
    if (marker === 'node_modules') mkdirSync(path);
    else writeFileSync(path, '');
    assert.throws(
      () => assertIsolatedAncestors(target),
      (error) => error.message.includes(path),
    );
    rmSync(path, { recursive: true });
  }
});

test('parses options and parent override with flag precedence', () => {
  assert.deepEqual(parseArguments([], { ISOLATED_GATE_PARENT: '/env' }), {
    parent: '/env',
    keep: false,
  });
  assert.deepEqual(
    parseArguments(['--parent', '/flag', '--keep'], { ISOLATED_GATE_PARENT: '/env' }),
    { parent: '/flag', keep: true },
  );
  assert.throws(() => parseArguments(['--parent']), /--parent/u);
  assert.throws(() => parseArguments(['--unknown']), /--unknown/u);
});

test('removes ambient color and Nx settings while preserving useful environment', () => {
  const env = normalizeEnvironment(
    {
      PATH: '/bin',
      HOME: '/home',
      npm_config_store_dir: '/store',
      HTTPS_PROXY: 'proxy',
      FORCE_COLOR: '1',
      NO_COLOR: '1',
      NX_DAEMON: 'true',
      NX_SKIP_NX_CACHE: 'false',
      NX_CACHE_DIRECTORY: '/elsewhere',
      NX_WORKSPACE_DATA_DIRECTORY: '/elsewhere',
      NX_CLOUD_ACCESS_TOKEN: 'secret',
    },
    '/copy',
  );
  for (const name of ['FORCE_COLOR', 'NO_COLOR', 'NX_CLOUD_ACCESS_TOKEN'])
    assert.equal(env[name], undefined);
  assert.ok(env.PATH.endsWith(':/bin'));
  assert.equal(env.HOME, '/home');
  assert.equal(env.npm_config_store_dir, '/store');
  assert.equal(env.HTTPS_PROXY, 'proxy');
  assert.equal(env.NX_DAEMON, 'false');
  assert.equal(env.NX_SKIP_NX_CACHE, 'true');
  assert.equal(env.NX_CACHE_DIRECTORY, '/copy/.nx/cache');
  assert.equal(env.NX_WORKSPACE_DATA_DIRECTORY, '/copy/.nx/workspace-data');
});

test('warns that uncommitted changes are excluded', () => {
  const warnings = [];
  warnIfDirty(' M file\n', (message) => warnings.push(message));
  assert.match(warnings[0], /uncommitted changes.*not included/iu);
  warnIfDirty('', (message) => warnings.push(message));
  assert.equal(warnings.length, 1);
});
