/**
 * Wrapper data that built-in rules add to `sh-ast/analyze`'s
 * `DEFAULT_TRANSPARENT_WRAPPERS` when they ask
 * `ShellSourceCode.resolveInvokedCommand` which command an invocation runs.
 *
 * Everything here is a `WrapperSpec`: data that tells `resolveArgv0` how to
 * find the word a wrapper runs. No rule logic lives here, and no entry makes
 * a safety judgment. Each rule decides which of these entries it follows.
 */
import type { WrapperSpec } from 'sh-ast/analyze';

/**
 * Bash's `builtin [shell-builtin [args …]]`: runs the named builtin, bypassing
 * any function of the same name. It takes no options of its own, so the word
 * after it is the command it runs. Only the exact builtin name has these
 * semantics; an executable path with the same basename is an ordinary program.
 *
 * `sh-ast/analyze`'s default wrapper table leaves `builtin` out, so
 * `builtin "$x"` would otherwise resolve to the static command `builtin`.
 *
 * @see https://www.gnu.org/software/bash/manual/bash.html#Bash-Builtins — `builtin`
 * @internal
 */
export const BUILTIN_WRAPPER: WrapperSpec = { names: ['builtin'], shellBuiltin: true };

/**
 * The single-letter shell options that take no operand when a shell is
 * invoked: every option letter the `set` builtin accepts, plus Bash's
 * invocation-only `-i`, `-l`, `-r` and `-D`. `-c`, `-s` and `-o`/`-O` are
 * absent on purpose: they are modeled separately in {@link SHELL_WRAPPER}.
 *
 * @see https://www.gnu.org/software/bash/manual/bash.html#Invoking-Bash
 * @see https://www.gnu.org/software/bash/manual/bash.html#The-Set-Builtin
 * @see https://pubs.opengroup.org/onlinepubs/9699919799/utilities/sh.html — POSIX `sh` options
 */
const SHELL_NO_ARG_LETTERS: readonly string[] = [
  'a',
  'b',
  'e',
  'f',
  'h',
  'k',
  'm',
  'n',
  'p',
  't',
  'u',
  'v',
  'x',
  'B',
  'C',
  'E',
  'H',
  'P',
  'T',
  'i',
  'l',
  'r',
  'D',
];

/**
 * A shell invoked as a command (`bash …`, `sh …`), modeled as a wrapper so the
 * command it runs is found the same way as for `env` or `sudo`:
 *
 * - `bash script.sh` runs `script.sh`; the options before it are skipped.
 * - `bash -c STRING` (and `-c` clustered after one other option letter, such
 *   as `bash -lc STRING` or `bash -ec STRING`) runs code embedded in a
 *   string. `-c` is an unresolvable flag, so `resolveArgv0` reports the
 *   effective command as `{ static: false, reason: 'embedded-command' }`
 *   instead of guessing at the string's contents.
 * - `bash -s` (and `bash` with no operand) reads its commands from standard
 *   input. `-s` stops the chain: the shell itself is the effective command.
 *
 * `+`-prefixed option letters (`+x`) turn an option off and take no operand.
 * `-o`/`+o` and Bash's `-O`/`+O` take an option name. An option this entry
 * does not know makes `resolveArgv0` report `'unknown-flag'`, never a guess.
 *
 * `resolveArgv0` clusters `noArgFlags` with a following `argFlags` entry, but
 * not with `unresolvableFlags` or `stopsChainFlags`, so the one-letter
 * clusters ending in `c` or `s` are listed as exact tokens. Longer clusters
 * (`-xec`) end in `'unknown-flag'`.
 *
 * Wrapper names also match the final segment of absolute paths (`/bin/bash`).
 * Relative paths require an exact table entry.
 *
 * @see https://www.gnu.org/software/bash/manual/bash.html#Invoking-Bash
 * @see https://pubs.opengroup.org/onlinepubs/9699919799/utilities/sh.html — POSIX `sh`
 * @internal
 */
export const SHELL_WRAPPER: WrapperSpec = {
  names: ['bash', 'sh', 'dash', 'ksh', 'mksh', 'zsh'],
  noArgFlags: [
    ...SHELL_NO_ARG_LETTERS.map((letter) => `-${letter}`),
    '--debugger',
    '--dump-po-strings',
    '--dump-strings',
    '--help',
    '--login',
    '--noediting',
    '--noprofile',
    '--norc',
    '--posix',
    '--pretty-print',
    '--restricted',
    '--verbose',
    '--version',
  ],
  noArgFlagPattern: /^\+[abefhkmnptuvxBCEHPT]+$/,
  argFlags: ['-o', '+o', '-O', '+O', '--init-file', '--rcfile'],
  unresolvableFlags: ['-c', ...SHELL_NO_ARG_LETTERS.map((letter) => `-${letter}c`)],
  stopsChainFlags: ['-s', ...SHELL_NO_ARG_LETTERS.map((letter) => `-${letter}s`)],
};
