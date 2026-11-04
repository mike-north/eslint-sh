/**
 * The one wrapper table that rules comparing declarations against usage
 * pass to `harvestCommands` (`./harvest-commands.ts`).
 *
 * `no-undeclared-commands` and `no-unused-declarations` must agree exactly on
 * which commands a file uses, or one would report a command the other calls
 * unused. Usage depends on the wrapper table, so both build it here from the
 * same inputs: the file's dialect, the network wrapper from
 * `settings.sh.networkWrapper`, and the rule's `transparentWrappers` option
 * names.
 */
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-ast/analyze';
import type { WrapperSpec } from 'sh-ast/analyze';
import type { ShellDialect } from '../language/shell-language-options.js';
import { BATS_RUN_WRAPPER } from './builtins/bats.js';

/**
 * Wrappers a dialect's runtime provides beyond sh-ast's defaults: bats' `run`
 * for `bats` files.
 */
const DIALECT_WRAPPERS: Readonly<Partial<Record<ShellDialect, readonly WrapperSpec[]>>> = {
  bats: [BATS_RUN_WRAPPER],
};

/**
 * Returns the transparent-wrapper table for harvesting a `dialect` file
 * with the given configured wrapper names, in this order:
 *
 * 1. `sh-ast/analyze`'s `DEFAULT_TRANSPARENT_WRAPPERS` (`sudo`, `env`, …);
 * 2. the dialect's own wrappers (`run` under `bats`);
 * 3. the project's network wrapper (`settings.sh.networkWrapper`), when set,
 *    with the options its spec declares: a wrapper that network commands must
 *    run through runs the command after it;
 * 4. one name-only entry per configured name. A name-only entry recognizes
 *    no flags, so `with-retry -n 3 curl` stops at `-n` rather than guessing
 *    past it.
 *
 * The first entry whose names match is the one used, so a network wrapper
 * spec with options wins over a name-only entry for the same name.
 *
 * @param dialect - The linted file's `sourceCode.dialect`.
 * @param wrapperNames - The rule's `transparentWrappers` option names.
 * @param networkWrapper - The spec from `settings.sh.networkWrapper`, or `null`.
 * @internal
 */
export function harvestWrapperTable(
  dialect: ShellDialect,
  wrapperNames: readonly string[],
  networkWrapper: WrapperSpec | null = null,
): readonly WrapperSpec[] {
  return [
    ...DEFAULT_TRANSPARENT_WRAPPERS,
    ...(DIALECT_WRAPPERS[dialect] ?? []),
    ...(networkWrapper === null ? [] : [networkWrapper]),
    ...wrapperNames.map((name): WrapperSpec => ({ names: [name] })),
  ];
}
