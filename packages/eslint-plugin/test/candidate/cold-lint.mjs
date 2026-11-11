/**
 * Runs one real lint in a fresh process after verifying the parser resolved from that plugin.
 * No parser call precedes the measured first lint; the microtask proves synchronous completion,
 * while the receipt proves which linked or installed code and WASM the process can load.
 */
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { observeSyntaxOperations } from './observe-syntax-operations.mjs';
import {
  assertCandidatePackage,
  readCandidateReceipt,
  resolveCandidatePackage,
} from './receipt.ts';

const [importer, mode, publicImporter = importer] = process.argv.slice(2);
assert.ok(importer, 'plugin importer path is required');
assert.ok(mode === 'worktree' || mode === 'installed', 'candidate mode is required');
const receipt = readCandidateReceipt(process.env.SH_AST_CANDIDATE_RECEIPT);
const packageDir = assertCandidatePackage(receipt, resolveCandidatePackage(importer), false);
const analysisReceipt = readCandidateReceipt(
  process.env.SH_ANALYSIS_CANDIDATE_RECEIPT,
  'sh-analysis',
);
const analysisPackageDir = assertCandidatePackage(
  analysisReceipt,
  resolveCandidatePackage(importer, 'sh-analysis'),
  false,
);
// Analysis and ESLint must observe the same selected syntax implementation.
assert.equal(
  resolveCandidatePackage(join(analysisPackageDir, 'dist', 'index.js')),
  packageDir,
  'analysis and ESLint resolve different syntax packages',
);
let wasmInstances = 0;
const operations = observeSyntaxOperations(() => {
  wasmInstances += 1;
});
const require = createRequire(importer);
const { Linter } = await import(pathToFileURL(require.resolve('eslint')).href);
const { default: plugin } = await import(pathToFileURL(publicImporter).href);
assert.equal(wasmInstances, 0, 'module import initialized WASM before the first real lint');
const linter = new Linter();
let projectionOperations;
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
                File() {
                  projectionOperations = [...operations];
                  const inventory = context.sourceCode.getCommandInventory();
                  assert.equal(inventory.commands[0].argv0.text, 'echo');
                  assert.deepEqual(inventory.uncertainties, []);
                },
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
assert.equal(wasmInstances, 1, 'first real lint did not create the one observed WASM instance');
assert.deepEqual(
  messages.map(({ message }) => message),
  ['candidate:hello'],
);
assert.equal(
  messages.some(({ fatal }) => fatal),
  false,
);
assert.deepEqual(
  projectionOperations,
  ['parse-with-positions'],
  'projection repeated live subtree operations',
);
assert.deepEqual(
  operations,
  ['parse-with-positions', 'pos'],
  'unexpected syntax work during first inventory helper',
);
// Preserve the original cold parse budget before exercising separate editing and printing.
const firstLintOperations = [...operations];
const syntax = await import(pathToFileURL(require.resolve('sh-ast')).href);
// The example rule imports `sh-ast`, which resolves from wherever the
// rule module is loaded. Installed mode copies the example into the consumer project,
// so direct syntax imports must resolve that installation's selected binding.
const fixturePath = fileURLToPath(new URL('../fixtures/printed-fix-rule.ts', import.meta.url));
let ruleModulePath = fixturePath;
if (mode === 'installed') {
  const marker = `${sep}node_modules${sep}`;
  // The first `node_modules` segment marks the installing project's root.
  const markerIndex = importer.indexOf(marker);
  assert.notEqual(
    markerIndex,
    -1,
    `installed plugin importer is not inside node_modules: ${importer}`,
  );
  const projectDir = importer.slice(0, markerIndex);
  ruleModulePath = join(mkdtempSync(join(projectDir, 'printed-fix-rule-')), 'printed-fix-rule.ts');
  copyFileSync(fixturePath, ruleModulePath);
}
assert.equal(
  realpathSync(createRequire(ruleModulePath).resolve('sh-ast')),
  realpathSync(require.resolve('sh-ast')),
  'example rule resolved a different syntax binding from the plugin under test',
);
const { createPrintedFixRule } = await import(pathToFileURL(ruleModulePath).href);
const source = "printf '%s\\n' 'old 🎉'\n";
let observedEdits = 0;
const rule = createPrintedFixRule(
  'file',
  ({ sourceCode, originalRoot, originalJson, originalSteps, editable }) => {
    observedEdits += 1;
    assert.equal(sourceCode.ast, originalRoot);
    assert.equal(JSON.stringify(sourceCode.ast), originalJson);
    assert.deepEqual([...sourceCode.traverse()], originalSteps);
    assert.equal([...sourceCode.traverse()][0], originalSteps[0]);
    assert.equal(sourceCode.getText(), source);
    assert.equal(editable.Type, 'File');
    assert.notEqual(editable, sourceCode.getSyntax(originalRoot));
    assert.ok(originalJson.includes('old 🎉'));
    assert.equal(originalJson.includes('new 🎉'), false);
    assert.equal(sourceCode.getParent(originalRoot.stmts[0]), originalRoot);
  },
);
const configuration = {
  files: ['**/*.sh'],
  plugins: { sh: plugin, printed: { rules: { replace: rule } } },
  language: 'sh/sh',
  rules: { 'printed/replace': 'error' },
};
let fixMicrotaskRan = false;
queueMicrotask(() => {
  fixMicrotaskRan = true;
});
const fixed = linter.verifyAndFix(source, configuration, { filename: 'printed.sh' });
assert.equal(fixMicrotaskRan, false, 'printed fix yielded before producing its result');
assert.equal(fixed.fixed, true);
assert.deepEqual(fixed.messages, []);
assert.equal(fixed.output, "printf '%s\\n' 'new 🎉'\n");
assert.equal(observedEdits, 1);
// Freeze the measured edit path before an independent syntax reparse of its output.
const printedFixOperations = operations.slice(firstLintOperations.length);
const calls = [];
syntax.walk(syntax.parseSync(fixed.output), (node) => {
  if (node?.Type === 'CallExpr') {
    calls.push(
      (node.Args ?? []).map((word) => {
        assert.equal(word?.Parts?.length, 1);
        const part = word.Parts[0];
        assert.ok(part?.Type === 'Lit' || part?.Type === 'SglQuoted');
        return part.Value;
      }),
    );
  }
  return true;
});
assert.deepEqual(calls, [['printf', '%s\\n', 'new 🎉']]);
const stable = linter.verifyAndFix(fixed.output, configuration, { filename: 'printed.sh' });
assert.deepEqual(stable, { fixed: false, messages: [], output: fixed.output });
assert.ok(
  printedFixOperations.includes('print'),
  'fix did not use the actual upstream printer bridge',
);
// The helpers edit a copy of the original syntax; only re-linting the fixed output parses again.
assert.equal(
  printedFixOperations.includes('parse'),
  false,
  'printed fix re-parsed the source instead of copying its syntax',
);
console.log(
  JSON.stringify({
    packageDir,
    publicImporter,
    analysisPackageDir,
    analysisSourceCommit: analysisReceipt.sourceCommit,
    analysisTarballSha256: analysisReceipt.tarballSha256,
    firstHelperSynchronous: true,
    coldWasmInstancesBeforeLint: 0,
    wasmInstancesAfterFirstLint: wasmInstances,
    sourceCommit: receipt.sourceCommit,
    sourcePatchSha256: receipt.sourcePatchSha256,
    tarballSha256: receipt.tarballSha256,
    firstLintSynchronous: true,
    operations: firstLintOperations,
    printedFix: {
      firstFixSynchronous: true,
      outputReparsed: true,
      fixed: fixed.fixed,
      output: fixed.output,
      arguments: calls[0],
      stableSecondPass: true,
      originalViewsUnchanged: true,
      operations: printedFixOperations,
    },
    messages: messages.map(({ message }) => message),
  }),
);
