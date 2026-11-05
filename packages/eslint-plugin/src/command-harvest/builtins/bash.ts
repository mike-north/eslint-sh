/**
 * The commands bash runs as builtins: data for the command harvest, never
 * rule logic.
 *
 * Source: the Bash Reference Manual for **Bash 5.3**, chapter 4 "Shell
 * Builtin Commands" (§4.1 Bourne Shell Builtins, §4.2 Bash Builtin Commands,
 * §4.3 Modifying Shell Behavior: `set`, `shopt`), plus the builtins that
 * chapter defers to other chapters: §6.8.1 Directory Stack Builtins
 * (`dirs`, `popd`, `pushd`), §7.2 Job Control Builtins (`bg`, `fg`, `jobs`,
 * `kill`, `wait`, `disown`, `suspend`), §8.7 Programmable Completion
 * Builtins (`compgen`, `complete`, `compopt`) and §9.2 Bash History Builtins
 * (`fc`, `history`). `true` and `false` are builtins in every bash release
 * (`help true`) although the manual describes them only as utilities.
 * Cross-checked against `compgen -b` from bash 5.3.9, which prints exactly
 * this list.
 *
 * Reserved words (`if`, `time`, `[[`, `function`, …) are not here: the
 * parser never produces them as command words.
 *
 * The list is the latest bash's, and is not narrowed by `minBashVersion`:
 * `mapfile`, `readarray` and `compopt` (added in bash 4.0) are builtins here
 * even for a file configured as bash 3.2. Whether a script may use them on
 * an old bash is a version-compatibility question, not a dependency one.
 *
 * @see https://www.gnu.org/software/bash/manual/bash.html#Shell-Builtin-Commands
 * @see https://www.gnu.org/software/bash/manual/bash.html#Directory-Stack-Builtins
 * @see https://www.gnu.org/software/bash/manual/bash.html#Job-Control-Builtins
 * @see https://www.gnu.org/software/bash/manual/bash.html#Programmable-Completion-Builtins
 * @see https://www.gnu.org/software/bash/manual/bash.html#Bash-History-Builtins
 */

/**
 * Every bash 5.3 builtin command name, in `compgen -b` order.
 *
 * @internal
 */
export const BASH_BUILTINS: readonly string[] = Object.freeze([
  '.',
  ':',
  '[',
  'alias',
  'bg',
  'bind',
  'break',
  'builtin',
  'caller',
  'cd',
  'command',
  'compgen',
  'complete',
  'compopt',
  'continue',
  'declare',
  'dirs',
  'disown',
  'echo',
  'enable',
  'eval',
  'exec',
  'exit',
  'export',
  'false',
  'fc',
  'fg',
  'getopts',
  'hash',
  'help',
  'history',
  'jobs',
  'kill',
  'let',
  'local',
  'logout',
  'mapfile',
  'popd',
  'printf',
  'pushd',
  'pwd',
  'read',
  'readarray',
  'readonly',
  'return',
  'set',
  'shift',
  'shopt',
  'source',
  'suspend',
  'test',
  'times',
  'trap',
  'true',
  'type',
  'typeset',
  'ulimit',
  'umask',
  'unalias',
  'unset',
  'wait',
]);
