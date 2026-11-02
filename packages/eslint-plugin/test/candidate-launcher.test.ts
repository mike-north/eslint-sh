/** The dedicated command must fail before test discovery when no explicit candidate was supplied. */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('refuses an unconfigured candidate run instead of skipping the gate', () => {
  const env = { ...process.env };
  delete env.SH_AST_CANDIDATE_RECEIPT;
  const result = spawnSync(
    process.execPath,
    ['--experimental-strip-types', fileURLToPath(new URL('./candidate/run.mjs', import.meta.url))],
    { env, encoding: 'utf8' },
  );
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain('SH_AST_CANDIDATE_RECEIPT');
});
