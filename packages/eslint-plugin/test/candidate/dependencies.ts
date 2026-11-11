/**
 * Temporary test installations may replace published dependencies only through
 * explicit, hash-verified producer receipts. Ordinary runs retain registry ranges;
 * these overrides never enter a package manifest or committed lockfile.
 */
import { readCandidateReceipt } from './receipt.js';

/** Verified prospective artifacts supplied for one cross-package acceptance run. @internal */
export function candidateDependencyOverrides(): Readonly<Record<string, string>> {
  const overrides: Record<string, string> = {};
  for (const [name, setting] of [
    ['sh-ast', 'SH_AST_CANDIDATE_RECEIPT'],
    ['sh-analysis', 'SH_ANALYSIS_CANDIDATE_RECEIPT'],
  ] as const) {
    const path = process.env[setting];
    if (path !== undefined) {
      overrides[name] = `file:${readCandidateReceipt(path, name).tarballPath}`;
    }
  }
  return overrides;
}
