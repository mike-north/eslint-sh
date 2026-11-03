/**
 * Which command names the shell itself provides for a given dialect.
 *
 * A builtin runs inside the shell, so a script never depends on it being
 * installed, and the command harvest drops it. Under `bats`, the helper
 * functions bats-core defines for every test file (`run`, `load`, `skip`, …)
 * are provided the same way and are dropped too. The lists themselves are
 * data, each citing its source, in `./bash.ts`, `./posix.ts` and `./bats.ts`;
 * this module only maps each supported dialect to a combination of them.
 */
import type { ShellDialect } from '../../language/shell-language-options.js';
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
 * The builtin set for each dialect.
 *
 * - `bats` files are bash scripts run by bats, so they use the bash list
 *   plus bats-core's helpers.
 * - `mksh` and `zsh` have no list of their own yet. Both implement every
 *   POSIX builtin, so the POSIX list is a safe floor: it never counts a real
 *   external command as a builtin. Their own extra builtins (`print`,
 *   `whence`, `setopt`, …) are reported as commands until they get lists.
 */
const BUILTINS_BY_DIALECT: Readonly<Record<ShellDialect, ReadonlySet<string>>> = {
  bash: BASH,
  bats: BATS,
  posix: POSIX,
  mksh: POSIX,
  zsh: POSIX,
};

/**
 * Returns the set of command names that `dialect` provides without an
 * external command: its builtins, plus bats-core's helpers for `bats`.
 *
 * @internal
 */
export function builtinsForDialect(dialect: ShellDialect): ReadonlySet<string> {
  return BUILTINS_BY_DIALECT[dialect];
}
