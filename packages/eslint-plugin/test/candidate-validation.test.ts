/** Candidate-only acceptance uses the real plugin in a new process, without a warm parser imported by Vitest. */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  assertCandidatePackage,
  readCandidateReceipt,
  resolveCandidatePackage,
} from './candidate/receipt.js';

/** Ordinary tests may validate the registry baseline; only explicit configuration activates candidate acceptance. */
const receiptPath = process.env.SH_AST_CANDIDATE_RECEIPT;

describe.skipIf(!receiptPath)('resolved candidate acceptance', () => {
  it('loads exact candidate bytes from the plugin and completes its first lint before a microtask', () => {
    const receipt = readCandidateReceipt(receiptPath);
    const importer = fileURLToPath(new URL('../dist/index.js', import.meta.url));
    const packageDir = assertCandidatePackage(receipt, resolveCandidatePackage(importer), false);
    const output = execFileSync(
      process.execPath,
      [
        '--experimental-strip-types',
        fileURLToPath(new URL('./candidate/cold-lint.mjs', import.meta.url)),
        importer,
        'worktree',
      ],
      {
        env: process.env,
        encoding: 'utf8',
        timeout: 30_000,
      },
    );
    const result: unknown = JSON.parse(output);
    expect(result).toMatchObject({
      packageDir,
      tarballSha256: receipt.tarballSha256,
      firstLintSynchronous: true,
      firstHelperSynchronous: true,
      coldWasmInstancesBeforeLint: 0,
      wasmInstancesAfterFirstLint: 1,
      operations: ['parse-with-positions', 'pos'],
      messages: ['candidate:hello'],
      printedFix: {
        firstFixSynchronous: true,
        fixed: true,
        output: "printf '%s\\n' 'new 🎉'\n",
        arguments: ['printf', '%s\\n', 'new 🎉'],
        stableSecondPass: true,
        originalViewsUnchanged: true,
      },
    });
    console.info(`candidate resolved receipt: ${output.trim()}`);
  }, 40_000);
});
