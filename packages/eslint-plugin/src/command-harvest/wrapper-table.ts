/**
 * The one wrapper table that rules comparing declarations against usage
 * pass to `harvestCommands` (`./harvest-commands.ts`).
 *
 * `no-undeclared-commands` and `no-unused-declarations` must agree exactly on
 * which commands a file uses, or one would report a command the other calls
 * unused. Usage depends on the wrapper table, so both build it here from the
 * same inputs: the file's dialect and the rule's `transparentWrappers`
 * option names.
 */
import { defaultHarvestWrappers } from '@eslint-sh/ast-services';
import type { WrapperSpec } from 'sh-ast/analyze';
import { variantForDialect } from '../language/shell-language.js';
import type { ShellDialect } from '../language/shell-language-options.js';

/**
 * Returns the transparent-wrapper table for harvesting a `dialect` file
 * with the given configured wrapper names, in this order:
 *
 * 1. the shared harvest's default for the dialect (`defaultHarvestWrappers`
 *    from `@eslint-sh/ast-services`): `sh-ast/analyze`'s
 *    `DEFAULT_TRANSPARENT_WRAPPERS` (`sudo`, `env`, …), then `run` under
 *    `bats`;
 * 2. one name-only entry per configured name. A name-only entry recognizes
 *    no flags, so `with-retry -n 3 curl` stops at `-n` rather than guessing
 *    past it.
 *
 * @param dialect - The linted file's `sourceCode.dialect`.
 * @param wrapperNames - The rule's `transparentWrappers` option names.
 * @internal
 */
export function harvestWrapperTable(
  dialect: ShellDialect,
  wrapperNames: readonly string[],
): readonly WrapperSpec[] {
  return [
    ...defaultHarvestWrappers(variantForDialect(dialect)),
    ...wrapperNames.map((name): WrapperSpec => ({ names: [name] })),
  ];
}
