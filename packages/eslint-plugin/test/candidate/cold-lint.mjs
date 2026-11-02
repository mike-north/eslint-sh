/**
 * Runs one real lint in a fresh process after verifying the parser resolved from that plugin.
 * No parser call precedes the measured first lint; the microtask proves synchronous completion,
 * while the receipt proves which linked or installed code and WASM the process can load.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { observeSyntaxOperations } from './observe-syntax-operations.mjs';
import {
  assertCandidatePackage,
  readCandidateReceipt,
  resolveCandidatePackage,
} from './receipt.ts';

const [importer, mode] = process.argv.slice(2);
assert.ok(importer, 'plugin importer path is required');
assert.ok(mode === 'linked' || mode === 'installed', 'candidate mode is required');
const receipt = readCandidateReceipt(process.env.SH_AST_CANDIDATE_RECEIPT);
const packageDir = assertCandidatePackage(
  receipt,
  resolveCandidatePackage(importer),
  mode === 'linked',
);
const operations = observeSyntaxOperations();
const require = createRequire(importer);
const { Linter } = await import(pathToFileURL(require.resolve('eslint')).href);
const { default: plugin } = await import(pathToFileURL(importer).href);
const linter = new Linter();
let microtaskRan = false;
queueMicrotask(() => {
  microtaskRan = true;
});
const messages = linter.verify(
  'echo hello\n',
  {
    files: ['**/*.sh'],
    plugins: {
      sh: plugin,
      candidate: {
        rules: {
          receipt: {
            /** Report a genuinely nested source node, independent of raw AST scalar field naming. */
            create(context) {
              return {
                Lit(node) {
                  if (context.sourceCode.getText(node) === 'hello') {
                    context.report({ node, message: 'candidate:hello' });
                  }
                },
              };
            },
          },
        },
      },
    },
    language: 'sh/sh',
    rules: { 'candidate/receipt': 'error' },
  },
  { filename: 'candidate.sh' },
);
assert.equal(microtaskRan, false, 'first lint yielded before producing its result');
assert.deepEqual(
  messages.map(({ message }) => message),
  ['candidate:hello'],
);
assert.equal(
  messages.some(({ fatal }) => fatal),
  false,
);
assert.deepEqual(operations, ['parse-with-positions'], 'lint repeated live subtree operations');
console.log(
  JSON.stringify({
    packageDir,
    sourceCommit: receipt.sourceCommit,
    sourcePatchSha256: receipt.sourcePatchSha256,
    tarballSha256: receipt.tarballSha256,
    firstLintSynchronous: true,
    operations,
    messages: messages.map(({ message }) => message),
  }),
);
