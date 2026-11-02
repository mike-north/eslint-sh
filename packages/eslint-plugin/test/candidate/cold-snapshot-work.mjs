/**
 * Counts actual bridge operations for one cold, nested lint. Observing the WASM
 * export distinguishes bulk parse observations from per-node subtree transport
 * without relying on machine speed or mocking the syntax implementation.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { observeSyntaxOperations } from './observe-syntax-operations.mjs';

const [importer] = process.argv.slice(2);
assert.ok(importer, 'plugin importer path is required');

const operations = observeSyntaxOperations();

const require = createRequire(importer);
const { Linter } = await import(pathToFileURL(require.resolve('eslint')).href);
const { default: plugin } = await import(pathToFileURL(importer).href);
const linter = new Linter();
const source = `${'if true; then\n'.repeat(12)}echo target\n${'fi\n'.repeat(12)}`;
let firstLintSynchronous = true;
queueMicrotask(() => {
  firstLintSynchronous = false;
});
const messages = linter.verify(
  source,
  {
    files: ['**/*.sh'],
    plugins: {
      sh: plugin,
      probe: {
        rules: {
          target: {
            /** An innermost node must remain reachable through the complete projected tree. */
            create(context) {
              return {
                Lit(node) {
                  if (context.sourceCode.getText(node) === 'target') {
                    context.report({ node, message: 'snapshot:target' });
                  }
                },
              };
            },
          },
        },
      },
    },
    language: 'sh/sh',
    rules: { 'probe/target': 'error' },
  },
  { filename: 'nested.sh' },
);
console.log(
  JSON.stringify({
    operations,
    firstLintSynchronous,
    messages: messages.map(({ message, fatal }) => ({ message, fatal: fatal ?? false })),
  }),
);
