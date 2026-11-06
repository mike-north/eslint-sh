/**
 * Dedicated candidate acceptance cannot silently become a registry-baseline or skipped run.
 * Validate configuration before launching Vitest; bypass Nx so external candidate bytes are not cached away.
 */
import { spawnSync } from 'node:child_process';
import { readCandidateReceipt } from './receipt.ts';

readCandidateReceipt(process.env.SH_AST_CANDIDATE_RECEIPT);
readCandidateReceipt(process.env.SH_ANALYSIS_CANDIDATE_RECEIPT, 'sh-analysis');
const result = spawnSync('pnpm', ['exec', 'vitest', 'run', '--silent=false', '--maxWorkers=2'], {
  stdio: 'inherit',
  env: process.env,
});
if (result.error) {
  throw result.error;
}
process.exitCode = result.status ?? 1;
