/**
 * The sidecar convention, reading every sidecar under `root` once, when the
 * ESLint config loads, and keeping their text as plain data, which ESLint's
 * `--cache` sees. From `../declaration-conventions.md`, and run in CI.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseSidecar, sidecarPathFor } from './sidecar-convention.mjs';

/** A convention over the `*.commands` files under `root`, as they are now. */
export function sidecarSnapshot(root) {
  const sidecars = {};
  for (const entry of readdirSync(root, { recursive: true })) {
    if (entry.endsWith('.commands')) {
      sidecars[entry] = readFileSync(join(root, entry), 'utf8');
    }
  }
  return {
    sidecars, // data, not a closure: part of the config ESLint's cache hashes
    declaredCommands(sourceCode, file) {
      const path = sidecarPathFor(file.physicalFilename);
      const text = sidecars[relative(root, path)];
      return text === undefined ? [] : parseSidecar(text, relative(file.cwd, path));
    },
  };
}
