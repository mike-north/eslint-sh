/**
 * Packs this plugin for packed-install tests together with the workspace
 * packages it depends on at runtime.
 *
 * The plugin depends on `@eslint-sh/ast-services` through a `workspace:*`
 * range. `npm pack` would leave that range in the tarball, which no installer
 * outside this workspace understands; `pnpm pack` rewrites it to the sibling's
 * version, as `pnpm publish` does. The sibling is then supplied from its own
 * tarball through the consumer project's `overrides`, standing in for the
 * registry copy a real install would fetch. Nothing from the checkout is
 * reachable except through those tarballs.
 *
 * @see https://pnpm.io/cli/pack — `--json` output shape and `workspace:` rewriting
 * @see https://docs.npmjs.com/cli/v10/configuring-npm/package-json#overrides
 */
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The plugin package directory. */
const pluginDir = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The workspace packages the plugin's tarball depends on, by name, with their directories. */
const RUNTIME_WORKSPACE_DEPENDENCIES = {
  '@eslint-sh/ast-services': join(pluginDir, '..', 'ast-services'),
} as const;

/** The packed plugin and the `overrides` that supply its workspace dependencies. @internal */
export interface PackedPlugin {
  /** Absolute path of the plugin tarball. */
  readonly tarball: string;
  /** Package name → `file:` spec of that package's tarball, for a consumer's `overrides`. */
  readonly overrides: Readonly<Record<string, string>>;
}

/**
 * Packs one package with pnpm into `destination` and returns the tarball's
 * absolute path. `ignore-scripts` skips `prepack` (`api-extractor run`): the
 * declaration rollups are produced beforehand by `check:api-report`, and
 * regenerating them here could race other packages' tests.
 */
function pnpmPack(packageDir: string, destination: string): string {
  const stdout = execFileSync(
    'pnpm',
    ['pack', '--json', '--pack-destination', destination, '--config.ignore-scripts=true'],
    { cwd: packageDir, encoding: 'utf8' },
  );
  const jsonStart = stdout.indexOf('{');
  if (jsonStart === -1) {
    throw new Error(`pnpm pack --json produced no JSON object:\n${stdout}`);
  }
  return (JSON.parse(stdout.slice(jsonStart)) as { filename: string }).filename;
}

/** Packs the plugin and each of its runtime workspace dependencies into `destination`. @internal */
export function packPluginWithWorkspaceDependencies(destination: string): PackedPlugin {
  return {
    tarball: pnpmPack(pluginDir, destination),
    overrides: Object.fromEntries(
      Object.entries(RUNTIME_WORKSPACE_DEPENDENCIES).map(([name, dir]) => [
        name,
        `file:${pnpmPack(dir, destination)}`,
      ]),
    ),
  };
}
