/**
 * Published types compose the generated public API with Node's require(ESM)
 * result. The relative dist path resolves both here and in the copied dist entry.
 * API Extractor cannot print the quoted export; installed-consumer
 * tests cover this declaration separately. Runtime properties share identities
 * with the ESM namespace and are non-enumerable, read-only plugin properties.
 */
import plugin from '../dist/eslint-plugin-api.js';
import type * as api from '../dist/eslint-plugin-api.js';

export { default } from '../dist/eslint-plugin-api.js';
export * from '../dist/eslint-plugin-api.js';

/** The plugin plus its hidden namespace properties, as returned by require(). @public */
declare const commonJsModule: typeof plugin & Readonly<typeof api>;
export { commonJsModule as 'module.exports' };
