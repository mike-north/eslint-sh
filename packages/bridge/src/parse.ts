import { ShParseError } from './errors.js';
import { normalize, type JsonValue } from './normalize.js';
import { callParse } from './wasm-instance.js';
import type { ParseOptions, ShFile } from './types.js';

interface ParseErrorPayload {
  message: string;
  filename: string;
  line: number;
  column: number;
  offset: number;
}

interface ErrorPayload {
  message: string;
}

interface ResultEnvelope {
  file?: JsonValue;
  parseError?: ParseErrorPayload;
  error?: ErrorPayload;
}

function isResultEnvelope(value: unknown): value is ResultEnvelope {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function asShFile(node: ReturnType<typeof normalize>): ShFile {
  if (node.type !== 'File') {
    throw new Error(`bridge: expected root node of type "File", got "${node.type}"`);
  }
  return node as ShFile;
}

/**
 * Synchronously parses shell source into a normalized AST.
 *
 * The first call instantiates the WASM shim synchronously (Node-only); the
 * instance is reused across subsequent calls, so repeated calls do not
 * re-instantiate (see design/ARCHITECTURE.md).
 *
 * Throws {@link ShParseError} on a shell syntax error, carrying the exact
 * position mvdan/sh reported. Throws a plain `Error` for configuration
 * failures that carry no source position — currently, an unrecognized
 * {@link ParseOptions.dialect}.
 *
 * @public
 */
export function parseSync(text: string, options?: ParseOptions): ShFile {
  const dialect = options?.dialect ?? 'bash';
  const filename = options?.filename ?? 'input.sh';

  const raw = callParse(text, dialect, filename);
  const result: unknown = JSON.parse(raw);
  if (!isResultEnvelope(result)) {
    throw new Error('bridge: WASM shim returned an unexpected payload shape');
  }
  if (result.parseError) {
    throw new ShParseError(result.parseError.message, {
      line: result.parseError.line,
      column: result.parseError.column,
      filename: result.parseError.filename,
    });
  }
  if (result.error) {
    throw new Error(result.error.message);
  }
  if (result.file === undefined) {
    throw new Error('bridge: WASM shim returned neither a file nor an error');
  }
  return asShFile(normalize(result.file, text));
}
