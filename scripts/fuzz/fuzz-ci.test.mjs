/**
 * The short, deterministic fuzz run CI performs: a fixed range of seeds with
 * every property, real shells included. A failure prints the runner's
 * summary, whose seeds reproduce it with `node scripts/fuzz/fuzz.mjs check SEED`.
 * Needs `pnpm build`, `bash` and `dash`.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { it } from 'node:test';
import { fileURLToPath } from 'node:url';

const runner = join(dirname(fileURLToPath(import.meta.url)), 'fuzz.mjs');

/** The seeds CI checks; fixed so that every CI run checks the same programs. */
const CI_SEEDS = { seed: 1, count: 150 };

it(`seeds ${CI_SEEDS.seed}..${CI_SEEDS.seed + CI_SEEDS.count - 1} pass every property`, () => {
  const result = spawnSync(
    process.execPath,
    [runner, '--seed', String(CI_SEEDS.seed), '--count', String(CI_SEEDS.count)],
    { encoding: 'utf8' },
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, new RegExp(`${CI_SEEDS.count} programs`, 'u'));
});
