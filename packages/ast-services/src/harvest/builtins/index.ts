/**
 * Which command names the shell itself provides for a given dialect.
 *
 * A builtin runs inside the shell, so a script never depends on it being
 * installed, and the command harvest drops it. Under bats, the helper
 * functions bats-core defines for every test file (`run`, `load`, `skip`, …)
 * are provided the same way and are dropped too. The lists themselves are
 * data, each citing its source, in `./bash.ts`, `./posix.ts` and `./bats.ts`;
 * this module only maps each supported parse variant to a combination of them.
 */
import { LangBash, LangBats, LangMirBSDKorn, LangPOSIX, LangZsh } from 'sh-ast';
import { BASH_BUILTINS } from './bash.js';
import { BATS_HELPERS } from './bats.js';
import {
  POSIX_CONVENTIONAL_BUILTINS,
  POSIX_REGULAR_BUILTINS,
  POSIX_SPECIAL_BUILTINS,
} from './posix.js';

/** Every bash builtin. */
const BASH: ReadonlySet<string> = new Set(BASH_BUILTINS);

/** Every bash builtin, plus the helpers bats-core defines for test files. */
const BATS: ReadonlySet<string> = new Set([...BASH_BUILTINS, ...BATS_HELPERS]);

/** Every POSIX builtin: special, regular, and conventionally built in. */
const POSIX: ReadonlySet<string> = new Set([
  ...POSIX_SPECIAL_BUILTINS,
  ...POSIX_REGULAR_BUILTINS,
  ...POSIX_CONVENTIONAL_BUILTINS,
]);

/**
 * The builtin set for each supported `sh-ast` parse variant.
 *
 * - Bats files are bash scripts run by bats, so they use the bash list plus
 *   bats-core's helpers.
 * - mksh and zsh have no list of their own yet. Both implement every POSIX
 *   builtin, so the POSIX list is a safe floor: it never counts a real
 *   external command as a builtin. Their own extra builtins (`print`,
 *   `whence`, `setopt`, …) are reported as commands until they get lists.
 */
const BUILTINS_BY_VARIANT: ReadonlyMap<number, ReadonlySet<string>> = new Map([
  [LangBash, BASH],
  [LangBats, BATS],
  [LangPOSIX, POSIX],
  [LangMirBSDKorn, POSIX],
  [LangZsh, POSIX],
]);

/**
 * Returns the set of command names that the `variant` dialect provides
 * without an external command: its builtins, plus bats-core's helpers for
 * `LangBats`.
 *
 * It is also the harvest's one validity check on `Variant`, since JavaScript
 * callers are not held to the `HarvestVariant` type. Only the five numbers
 * are accepted: a bigint, a numeric string or `null` naming the same dialect
 * is rejected rather than converted, so no value can pass this check and then
 * behave differently in the wrapper table, which compares numbers.
 *
 * @throws RangeError when `variant` is not one of the five dialect numbers
 * (`LangAuto` included: a harvest needs one definite dialect).
 * @internal
 */
export function builtinsForVariant(variant: unknown): ReadonlySet<string> {
  const builtins = typeof variant === 'number' ? BUILTINS_BY_VARIANT.get(variant) : undefined;
  if (builtins === undefined) {
    throw new RangeError(
      `unsupported sh-ast Variant for a command harvest: ${describeVariant(variant)}`,
    );
  }
  return builtins;
}

/** Spells a rejected `Variant` so its type is visible: `8n`, `"8"`, `null`, `32`. */
function describeVariant(variant: unknown): string {
  if (typeof variant === 'bigint') return `${String(variant)}n`;
  if (typeof variant === 'string') return JSON.stringify(variant);
  return String(variant);
}
