/**
 * Criterion 5 of https://github.com/mike-north/eslint-sh/issues/20:
 * `plugin.meta.version` must equal `package.json`'s `version` — read at
 * runtime, never hardcoded (see `src/version.ts`'s `readPackageVersion`,
 * required by the `no-hardcoded-versions` engineering convention: a
 * hardcoded literal silently drifts from the real release on every publish).
 * `meta.name` and `meta.namespace` must match design/PACKAGES.md's Naming
 * decision.
 *
 * @see design/PACKAGES.md — "Naming (decided 2026-07-16)" and the
 *   `@eslint-sh/eslint-plugin` plugin object shape
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import plugin from '../src/index.js';

const packageJsonPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json');

interface PackageJson {
  readonly name: string;
  readonly version: string;
}

function readPackageJson(): PackageJson {
  return JSON.parse(readFileSync(packageJsonPath, 'utf8')) as PackageJson;
}

describe('plugin.meta (criterion 5)', () => {
  it('meta.version equals package.json version (never a hardcoded literal)', () => {
    const pkg = readPackageJson();
    expect(plugin.meta.version).toBe(pkg.version);
  });

  it('meta.name matches the published package name', () => {
    const pkg = readPackageJson();
    expect(plugin.meta.name).toBe(pkg.name);
    expect(plugin.meta.name).toBe('@eslint-sh/eslint-plugin');
  });

  it('meta.namespace is "sh", per design/PACKAGES.md\'s Naming decision', () => {
    expect(plugin.meta.namespace).toBe('sh');
  });

  it('registers the ShellLanguage under the "sh" languages key', () => {
    expect(plugin.languages.sh).toBeDefined();
  });

  it('ships its built-in rules on plugin.rules', () => {
    expect(plugin.rules).toHaveProperty('no-secret-flags');
    expect(plugin.rules).toHaveProperty('no-eval');
    expect(plugin.rules).toHaveProperty('no-dynamic-invocation');
    expect(plugin.rules).toHaveProperty('require-shebang');
    expect(plugin.rules).toHaveProperty('require-strict-mode');
    expect(plugin.rules).toHaveProperty('no-undeclared-commands');
    expect(plugin.rules).toHaveProperty('require-network-wrapper');
    expect(plugin.rules).toHaveProperty('no-unused-declarations');
  });
});
