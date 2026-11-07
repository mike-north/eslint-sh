/**
 * Temp-directory helpers for tests that compare paths reported by a child process.
 *
 * ESLint reports real paths. On macOS `os.tmpdir()` sits under `/var`, a symlink to
 * `/private/var`, so a directory name taken from `mkdtempSync` is not a prefix of the paths ESLint
 * prints. Resolving the directory once, at creation, makes every later comparison use real paths.
 */
import { mkdtempSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

/** Creates a fresh directory under `parent` and returns its symlink-free absolute path. @internal */
export function createRealTempDir(parent: string, prefix: string): string {
  return realpathSync(mkdtempSync(join(parent, prefix)));
}
