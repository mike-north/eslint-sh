/**
 * The common Bash 3.2+ intrinsic numeric profile used by shell rules. Value
 * shape and assignment behavior are separate properties: a variable that
 * always yields an integer need not evaluate assigned text arithmetically.
 * Writable intrinsic setters still differ from ordinary string bindings;
 * their handling can vary between Bash versions.
 *
 * This is a name profile, not dataflow over unset, local, or declaration
 * attributes. Callers decide when intrinsic meaning applies. POSIX and other
 * shell dialects do not inherit this Bash profile, and newer Bash-only names
 * are excluded from the common minimum-version guarantee.
 */

/**
 * Every listed intrinsic yields a decimal integer. Writable setters control
 * the random generator, elapsed clock, or option parser; the other bindings
 * ignore assignments or reject them. Environment-controlled names such as
 * UID/EUID/COLUMNS, and later additions such as BASHPID/SRANDOM, are outside
 * this common profile.
 */
const INTEGER_BINDINGS: ReadonlyMap<string, 'writable' | 'ignored' | 'readonly'> = new Map([
  ['RANDOM', 'writable'],
  ['SECONDS', 'writable'],
  ['OPTIND', 'writable'],
  ['LINENO', 'ignored'],
  ['BASH_SUBSHELL', 'ignored'],
  ['PPID', 'readonly'],
]);

/** A name whose intrinsic value is numeric throughout the common Bash profile. @internal */
export function isBashIntegerVariable(name: string): boolean {
  return INTEGER_BINDINGS.has(name);
}

/**
 * A name with a non-ordinary writable integer setter. OPTIND can evaluate
 * assigned text as arithmetic; numeric output alone makes no such promise
 * about the other setters. Proofs that do not model these setters must fence
 * their writes rather than treat them as ordinary string assignments.
 * @internal
 */
export function hasSpecialBashIntegerSetter(name: string): boolean {
  return INTEGER_BINDINGS.get(name) === 'writable';
}
