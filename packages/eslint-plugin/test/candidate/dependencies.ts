/**
 * Temporary test installations may replace published dependencies only through
 * explicit, hash-verified producer receipts. Ordinary runs retain registry ranges;
 * these overrides never enter a package manifest or committed lockfile.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readCandidateReceipt, resolveCandidatePackage } from './receipt.js';

/** Direct imports in installed consumers follow the documented registry ranges. @internal */
export const REGISTRY_DEPENDENCY_RANGES = { 'sh-ast': '^0.13.0', 'sh-analysis': '^0.3.0' };

/** Verifies that the consumer and plugin load the same direct dependencies. @internal */
export function assertInstalledRegistryDependencies(consumer: string, plugin: string): void {
  const parser = resolveCandidatePackage(consumer);
  const analysis = resolveCandidatePackage(consumer, 'sh-analysis');
  assert.equal(resolveCandidatePackage(plugin), parser);
  assert.equal(resolveCandidatePackage(plugin, 'sh-analysis'), analysis);

  const analysisParser = resolveCandidatePackage(join(analysis, 'dist', 'index.js'));
  for (const [directory, version] of [
    [parser, /^0\.13\./u],
    [analysis, /^0\.3\./u],
    [analysisParser, /^0\.12\./u],
  ] as const) {
    const manifest = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')) as {
      version: string;
    };
    assert.match(manifest.version, version, directory);
  }
}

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
