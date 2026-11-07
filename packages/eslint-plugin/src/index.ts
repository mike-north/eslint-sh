/**
 * Node's CommonJS entry uses the same plugin as ESM and every preset. Helpers
 * remain non-enumerable so ESLint's plugin/config traversal sees only plugin
 * data, while existing namespace-style require properties retain their identity.
 * API Extractor reads api.ts instead: it cannot represent quoted export names.
 */
import plugin, * as api from './api.js';

export { default } from './api.js';
export * from './api.js';

for (const [name, value] of Object.entries(api)) {
  Object.defineProperty(plugin, name, {
    value,
    enumerable: false,
    writable: false,
    configurable: false,
  });
}

/**
 * The require(ESM) result is the plugin itself, augmented with the ESM namespace's
 * default and named values. This assertion describes the properties installed
 * above; it neither wraps nor copies the plugin, preserving preset identity.
 *
 * @public
 */
const commonJsModule = plugin as typeof plugin & Readonly<typeof api>;

export { commonJsModule as 'module.exports' };
