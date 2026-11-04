/**
 * The commands a POSIX `sh` runs as builtins: data for the command harvest,
 * never rule logic.
 *
 * Three groups, each from its own source (POSIX.1-2017, XCU Issue 7, whose
 * section numbers are used here):
 *
 * - **Special built-ins**, XCU §2.14 "Special Built-In Utilities": `break`,
 *   `:`, `continue`, `.`, `eval`, `exec`, `exit`, `export`, `readonly`,
 *   `return`, `set`, `shift`, `times`, `trap`, `unset`.
 * - **Regular built-ins**, XCU §2.9.1.1 "Command Search and Execution",
 *   step 1.d: the utilities a shell must invoke before searching `PATH`
 *   (`alias`, `bg`, `cd`, `command`, `false`, `fc`, `fg`, `getopts`, `hash`,
 *   `jobs`, `kill`, `newgrp`, `pwd`, `read`, `true`, `umask`, `unalias`,
 *   `wait`), plus `type` and `ulimit`, which the same step lists under the
 *   XSI option. POSIX.1-2024 (Issue 8) calls most of these "intrinsic
 *   utilities" (XCU §1.7).
 * - **Built in by every POSIX shell in practice**: `echo`, `printf`, `test`
 *   and `[`. POSIX specifies them as ordinary utilities that a shell may
 *   build in (XCU §1.6), and dash, ash, ksh, mksh and bash all do (see the
 *   "Builtins" section of dash(1)). Counting them as external would make
 *   nearly every script declare `echo`.
 *
 * Bash-only builtins such as `local`, `source` and `mapfile` are
 * deliberately absent: in a `posix` file they are commands that a POSIX
 * shell need not provide.
 *
 * @see https://pubs.opengroup.org/onlinepubs/9699919799/utilities/V3_chap02.html#tag_18_14 — XCU §2.14 Special Built-In Utilities
 * @see https://pubs.opengroup.org/onlinepubs/9699919799/utilities/V3_chap02.html#tag_18_09_01_01 — XCU §2.9.1.1 Command Search and Execution
 * @see https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap01.html — POSIX.1-2024 XCU §1.7 Intrinsic Utilities
 * @see https://man7.org/linux/man-pages/man1/dash.1.html — dash(1), "Builtins"
 */

/**
 * POSIX special built-in utilities (XCU §2.14).
 *
 * @internal
 */
export const POSIX_SPECIAL_BUILTINS: readonly string[] = Object.freeze([
  'break',
  ':',
  'continue',
  '.',
  'eval',
  'exec',
  'exit',
  'export',
  'readonly',
  'return',
  'set',
  'shift',
  'times',
  'trap',
  'unset',
]);

/**
 * POSIX regular built-in utilities (XCU §2.9.1.1 step 1.d, including the
 * XSI `type` and `ulimit`).
 *
 * @internal
 */
export const POSIX_REGULAR_BUILTINS: readonly string[] = Object.freeze([
  'alias',
  'bg',
  'cd',
  'command',
  'false',
  'fc',
  'fg',
  'getopts',
  'hash',
  'jobs',
  'kill',
  'newgrp',
  'pwd',
  'read',
  'true',
  'type',
  'ulimit',
  'umask',
  'unalias',
  'wait',
]);

/**
 * Utilities POSIX lets a shell build in, and every POSIX shell does.
 *
 * @internal
 */
export const POSIX_CONVENTIONAL_BUILTINS: readonly string[] = Object.freeze([
  'echo',
  'printf',
  'test',
  '[',
]);
