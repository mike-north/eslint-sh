/** Plugin version metadata comes from its own package; ESLINT_SH_PACKAGE_METADATA identifies an invalid package shape. Filesystem/JSON exceptions retain their native identity. */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Reads this package's own version from its `package.json` at runtime.
 * Never hardcoded: the plugin's `meta.version` must always reflect the
 * published version, verified by a test asserting the two match (see
 * `test/plugin-meta.test.ts`).
 *
 * Works identically whether this module runs as `src/version.ts` (vitest)
 * or the compiled `dist/version.js` (published package), since both sit one
 * directory below the package root that contains `package.json`.
 *
 * @internal
 */
export function readPackageVersion(): string {
  const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
  const packageJsonPath = join(packageRoot, 'package.json');
  const raw = readFileSync(packageJsonPath, 'utf8');
  const parsed: unknown = JSON.parse(raw);

  if (
    typeof parsed === 'object' &&
    parsed !== null &&
    !Array.isArray(parsed) &&
    typeof (parsed as Record<string, unknown>).version === 'string'
  ) {
    return (parsed as Record<string, unknown>).version as string;
  }

  throw Object.assign(
    new Error(
      `@eslint-sh/eslint-plugin: package.json at ${packageJsonPath} is missing a string "version" field`,
    ),
    { code: 'ESLINT_SH_PACKAGE_METADATA' },
  );
}
