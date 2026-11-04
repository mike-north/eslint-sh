/**
 * The pack's entry point: the rules for container entrypoint scripts, a convention that reads the
 * commands an image provides from a sidecar file, and a factory that wires both into a flat config.
 *
 * The convention reads its file when the config loads, so each image directory needs its own
 * config entry. `entrypointConfig` builds that entry, which keeps the wiring (plugin
 * registration, `language`, the setting, the rule levels) in one place that a consumer repeats per
 * image with only a glob and a file path.
 */
import shPlugin from '@eslint-sh/eslint-plugin';
import type { ESLint, Linter } from 'eslint';
import type { NoRootCommandsOptions } from './no-root-commands.js';
import { noRootCommands } from './no-root-commands.js';
import { requireExecHandoff } from './require-exec-handoff.js';
import { sidecarCommands } from './sidecar-convention.js';

export type { NoRootCommandsOptions } from './no-root-commands.js';
export { parseCommandsList, sidecarCommands } from './sidecar-convention.js';

/** The pack's plugin: its rules under the namespace consumers register it as (`entrypoint`). */
const pack = {
  meta: { name: 'example-container-entrypoint-pack', namespace: 'entrypoint' },
  rules: {
    'no-root-commands': noRootCommands,
    'require-exec-handoff': requireExecHandoff,
  },
} satisfies ESLint.Plugin;

/** What `entrypointConfig` needs to know about one image's entrypoint scripts. */
export interface EntrypointConfigOptions {
  /** Globs of the entrypoint scripts this entry covers, as in any flat-config entry. */
  readonly files: readonly string[];
  /** The sidecar commands file for these scripts. Absolute, or relative to the working directory (see `sidecarCommands`). */
  readonly commandsFile: string;
  /** Options for `entrypoint/no-root-commands`; omitted for its defaults. */
  readonly rootCommands?: NoRootCommandsOptions;
}

/**
 * One flat-config entry that lints the matched scripts with the pack's rules and with
 * `sh/no-undeclared-commands` and `sh/no-unused-declarations`, both reading the sidecar file.
 */
export function entrypointConfig(options: EntrypointConfigOptions): Linter.Config {
  return {
    name: `example-container-entrypoint-pack/${options.commandsFile}`,
    files: [...options.files],
    plugins: { sh: shPlugin, entrypoint: pack },
    language: 'sh/sh',
    settings: { sh: { declarationConvention: sidecarCommands(options.commandsFile) } },
    rules: {
      'entrypoint/require-exec-handoff': 'error',
      'entrypoint/no-root-commands': ['error', options.rootCommands ?? {}],
      'sh/no-undeclared-commands': 'error',
      'sh/no-unused-declarations': 'error',
    },
  };
}

export default pack;
