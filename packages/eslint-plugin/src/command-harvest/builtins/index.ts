/**
 * Which command names are shell builtins for a given dialect.
 *
 * A builtin runs inside the shell, so a script never depends on it being
 * installed, and the command harvest drops it. The lists themselves are data,
 * each citing its source, in `./bash.ts` and `./posix.ts`; this module only
 * maps each supported dialect to one of them.
 */
import type { ShellDialect } from '../../language/shell-language-options.js';
import { BASH_BUILTINS } from './bash.js';
import {
  POSIX_CONVENTIONAL_BUILTINS,
  POSIX_REGULAR_BUILTINS,
  POSIX_SPECIAL_BUILTINS,
} from './posix.js';

/** Every bash builtin. */
const BASH: ReadonlySet<string> = new Set(BASH_BUILTINS);

/** Every POSIX builtin: special, regular, and conventionally built in. */
const POSIX: ReadonlySet<string> = new Set([
  ...POSIX_SPECIAL_BUILTINS,
  ...POSIX_REGULAR_BUILTINS,
  ...POSIX_CONVENTIONAL_BUILTINS,
]);

/**
 * The builtin set for each dialect.
 *
 * - `bats` files are bash scripts, so they use the bash list.
 * - `mksh` and `zsh` have no list of their own yet. Both implement every
 *   POSIX builtin, so the POSIX list is a safe floor: it never counts a real
 *   external command as a builtin. Their own extra builtins (`print`,
 *   `whence`, `setopt`, …) are reported as commands until they get lists.
 */
const BUILTINS_BY_DIALECT: Readonly<Record<ShellDialect, ReadonlySet<string>>> = {
  bash: BASH,
  bats: BASH,
  posix: POSIX,
  mksh: POSIX,
  zsh: POSIX,
};

/**
 * Returns the set of command names that are builtins in `dialect`.
 *
 * @internal
 */
export function builtinsForDialect(dialect: ShellDialect): ReadonlySet<string> {
  return BUILTINS_BY_DIALECT[dialect];
}
