export { parseSync } from './parse.js';
export {
  ShBridgeError,
  ShBridgeInternalError,
  ShInvalidDialectError,
  ShParseError,
} from './errors.js';
export type { ShParseErrorInfo } from './errors.js';
export type { ParseOptions, Position, ShellDialect, ShFile, ShNode } from './types.js';
export { visitorKeys } from './visitor-keys.js';
export { walk } from './walk.js';
