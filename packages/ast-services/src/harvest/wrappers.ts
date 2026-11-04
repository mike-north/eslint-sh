/**
 * The transparent-wrapper table a command harvest follows when the caller
 * gives none: `sh-ast/analyze`'s defaults plus the wrappers a dialect's
 * runtime provides (bats' `run`).
 */
import { LangBash, LangBats } from 'sh-ast';
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-ast/analyze';
import type { WrapperSpec } from 'sh-ast/analyze';
import { BATS_RUN_WRAPPER } from './builtins/bats.js';
import { builtinsForVariant } from './builtins/index.js';

/**
 * Returns the wrapper table `harvestCommands` uses for `variant` when
 * `transparentWrappers` is not given: `sh-ast/analyze`'s
 * `DEFAULT_TRANSPARENT_WRAPPERS` (`sudo`, `env`, `nohup`, …), followed under
 * `LangBats` by bats' `run`, so that `run curl x` uses `curl`.
 *
 * It is exported so a caller can extend the default instead of replacing it:
 * `transparentWrappers: [...defaultHarvestWrappers(LangBats), { names: ['with-retry'] }]`.
 *
 * @param variant - The `sh-ast` dialect constant; `LangBash` when omitted.
 * @returns A new array on every call.
 * @throws RangeError when `variant` is not a dialect `sh-ast` parses.
 *
 * @public
 */
export function defaultHarvestWrappers(variant: number | bigint = LangBash): WrapperSpec[] {
  // Rejects an unsupported variant exactly as the harvest itself does.
  builtinsForVariant(variant);
  return Number(variant) === LangBats
    ? [...DEFAULT_TRANSPARENT_WRAPPERS, BATS_RUN_WRAPPER]
    : [...DEFAULT_TRANSPARENT_WRAPPERS];
}
