/**
 * Source-view construction must consume one parse-time observation batch. This
 * deterministic real-WASM check catches repeated subtree transport independently
 * of timing noise, while exercising cold synchronous linting and nested traversal.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('projects a nested lint with one parse-with-positions operation and no live bound calls', () => {
  const stdout = execFileSync(
    process.execPath,
    [
      fileURLToPath(new URL('./candidate/cold-snapshot-work.mjs', import.meta.url)),
      fileURLToPath(new URL('../dist/index.js', import.meta.url)),
    ],
    { encoding: 'utf8', timeout: 30_000 },
  );
  const observation: unknown = JSON.parse(stdout);
  expect(observation).toMatchObject({
    firstLintSynchronous: true,
    messages: [{ message: 'snapshot:target', fatal: false }],
  });
  expect(observation).toMatchObject({ operations: ['parse-with-positions'] });
}, 40_000);
