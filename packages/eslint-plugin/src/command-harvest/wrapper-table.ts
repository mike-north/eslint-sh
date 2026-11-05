/**
 * Built-in wrappers used when comparing command declarations with usage.
 * Both declaration rules compose this dialect scope with the shared project
 * facts through resolveTransparentWrappers, so they compute the same usage.
 */
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-ast/analyze';
import type { WrapperSpec } from 'sh-ast/analyze';
import type { ShellDialect } from '../language/shell-language-options.js';
import { BATS_RUN_WRAPPER } from './builtins/bats.js';

/** Wrappers a dialect runtime provides beyond sh-ast's defaults. */
const DIALECT_WRAPPERS: Readonly<Partial<Record<ShellDialect, readonly WrapperSpec[]>>> = {
  bats: [BATS_RUN_WRAPPER],
};

/**
 * Returns the built-in harvest scope for a dialect, including bats' in-process
 * `run` helper only in bats files. Project wrappers are resolved separately.
 * @internal
 */
export function harvestWrapperTable(dialect: ShellDialect): readonly WrapperSpec[] {
  return [...DEFAULT_TRANSPARENT_WRAPPERS, ...(DIALECT_WRAPPERS[dialect] ?? [])];
}
