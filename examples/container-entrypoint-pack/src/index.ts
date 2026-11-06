/**
 * The pack's entry point: the rules for container entrypoint scripts, a convention that reads the
 * commands an image provides from a sidecar file, and a factory that wires both into a flat config.
 *
 * `entrypointConfig` builds one config entry, which keeps the wiring (plugin registration,
 * `language`, the setting, the rule levels) in one place. Without a `commandsFile`, each script is
 * checked against its own sidecar, so one entry covers every image; with one, that file applies
 * to every script the entry matches.
 */
import shPlugin from '@eslint-sh/eslint-plugin';
import type { ESLint, Linter } from 'eslint';
import type { NoRootCommandsOptions } from './no-root-commands.js';
import { noRootCommands } from './no-root-commands.js';
import { requireExecHandoff } from './require-exec-handoff.js';
import { scriptSidecarCommands, sidecarCommands } from './sidecar-convention.js';

export type { NoRootCommandsOptions } from './no-root-commands.js';
export type { SidecarEntry, SidecarFileConvention } from './sidecar-convention.js';
export {
  parseCommandsEntries,
  parseCommandsList,
  scriptSidecarCommands,
  sidecarCommands,
  sidecarPathFor,
} from './sidecar-convention.js';

/** The pack's plugin: its rules under the namespace consumers register it as (`entrypoint`). @public */
const pack = {
  meta: { name: 'example-container-entrypoint-pack', namespace: 'entrypoint' },
  rules: {
    'no-root-commands': noRootCommands,
    'require-exec-handoff': requireExecHandoff,
  },
} satisfies ESLint.Plugin;

/** What `entrypointConfig` needs to know about one image's entrypoint scripts. @public */
export interface EntrypointConfigOptions {
  /** Globs of the entrypoint scripts this entry covers, as in any flat-config entry. */
  readonly files: readonly string[];
  /**
   * One sidecar commands file for all these scripts, absolute or relative to the working directory
   * (see `sidecarCommands`). Omitted, each script uses its own sidecar next to it (see
   * `scriptSidecarCommands`).
   */
  readonly commandsFile?: string;
  /** Options for `entrypoint/no-root-commands`; omitted for its defaults. */
  readonly rootCommands?: NoRootCommandsOptions;
}

/**
 * One flat-config entry that lints the matched scripts with the pack's rules and with
 * `sh/no-undeclared-commands` and `sh/no-unused-declarations`, both reading the sidecar file.
 * @public
 */
export function entrypointConfig(options: EntrypointConfigOptions): Linter.Config {
  return {
    name: `example-container-entrypoint-pack/${options.commandsFile ?? 'per-script sidecars'}`,
    files: [...options.files],
    plugins: { sh: shPlugin, entrypoint: pack },
    language: 'sh/sh',
    settings: {
      sh: {
        declarationConvention:
          options.commandsFile === undefined
            ? scriptSidecarCommands()
            : sidecarCommands(options.commandsFile),
      },
    },
    rules: {
      'entrypoint/require-exec-handoff': 'error',
      'entrypoint/no-root-commands': ['error', options.rootCommands ?? {}],
      'sh/no-undeclared-commands': 'error',
      'sh/no-unused-declarations': 'error',
    },
  };
}

export { pack as default };
