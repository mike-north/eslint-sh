/**
 * Counts actual bridge operations for one cold, nested lint. Observing the WASM
 * export distinguishes bulk parse observations from per-node subtree transport
 * without relying on machine speed or mocking the syntax implementation.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const [importer] = process.argv.slice(2);
assert.ok(importer, 'plugin importer path is required');

/** The unmodified constructor still creates the real Go/WASM instance. */
const NativeInstance = WebAssembly.Instance;
/** Only bridge operation names are observed; payloads still cross the real ABI. */
const operations = [];
/** Each native instance keeps a stable export facade throughout Go initialization. */
const exportFacades = new WeakMap();
const decoder = new TextDecoder();
WebAssembly.Instance = class extends NativeInstance {
  get exports() {
    let facade = exportFacades.get(this);
    if (!facade) {
      const original = super.exports;
      facade = {
        ...original,
        syntaxProcess(operationPtr, operationLength, ...args) {
          operations.push(
            decoder.decode(new Uint8Array(original.mem.buffer, operationPtr, operationLength)),
          );
          return original.syntaxProcess(operationPtr, operationLength, ...args);
        },
      };
      exportFacades.set(this, facade);
    }
    return facade;
  }
};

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
