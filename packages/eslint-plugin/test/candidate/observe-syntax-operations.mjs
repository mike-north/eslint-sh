/**
 * Observes bridge work in disposable cold-process probes. Install before parser
 * initialization; the real WASM constructor and exports still execute unchanged.
 * Only operation names are copied, so the observation does not inspect syntax
 * payloads or replace the behavior whose work is being counted.
 */

/**
 * Returns the live operation log for this fresh process. An optional instance
 * observer lets the cold probe distinguish module imports from runtime initialization.
 * @internal
 */
export function observeSyntaxOperations(onInstance) {
  const NativeInstance = WebAssembly.Instance;
  const operations = [];
  /** Go initialization and later calls must share the same facade for an instance. */
  const exportFacades = new WeakMap();
  const decoder = new TextDecoder();
  WebAssembly.Instance = class extends NativeInstance {
    constructor(module, imports) {
      super(module, imports);
      onInstance?.();
    }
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
  return operations;
}
