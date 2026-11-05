/**
 * Shared reading of a shebang line's interpreter, so every rule that asks
 * "which shell does this file name?" gets one answer instead of re-deriving it.
 */

/**
 * `env` options that consume the following word as their argument
 * (GNU coreutils and BSD spellings). Skipping that word keeps it from being
 * mistaken for the command `env` runs.
 */
const ENV_OPTIONS_WITH_ARGUMENT: ReadonlySet<string> = new Set([
  '-u',
  '--unset',
  '-C',
  '--chdir',
  '-P',
]);

/** A `NAME=value` word, which `env` treats as an environment assignment. */
const ENV_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/u;

/** The final path segment of `path` (`/usr/local/bin/bash` → `bash`). */
function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/**
 * The command an `env` shebang runs, given the words after `env`, or
 * `undefined` when there is none. Options, their arguments, and `NAME=value`
 * assignments are skipped; `--` ends the options, but assignments after it
 * still apply (GNU `env -- FOO=1 sh` runs `sh`). `-S` (split string) is transparent here because
 * the shebang's words are already split on whitespace, so `env -S bash -e`
 * runs `bash`.
 */
function envCommand(words: readonly string[]): string | undefined {
  for (let index = 0; index < words.length; index++) {
    const word = words[index];
    if (word === '--') {
      return words.slice(index + 1).find((operand) => !ENV_ASSIGNMENT.test(operand));
    }
    // GNU env sees the whole kernel argument as an option name unless the long form uses '='.
    if (word === '--split-string') return undefined;
    if (word === '-S') continue;
    if (word.startsWith('--split-string=')) {
      return word.slice('--split-string='.length) || words[index + 1];
    }
    if (word.startsWith('-S')) {
      return word.slice('-S'.length);
    }
    if (ENV_OPTIONS_WITH_ARGUMENT.has(word)) {
      index++;
      continue;
    }
    if (word.startsWith('-') || ENV_ASSIGNMENT.test(word)) {
      continue;
    }
    return word;
  }
  return undefined;
}

/**
 * The shell basename a shebang's interpreter part (everything after `#!`)
 * runs, or `undefined` when it names no usable interpreter: either an absolute
 * path (`/usr/local/bin/bash` → `bash`), or an absolute path to `env` whose
 * command is the shell (`/usr/bin/env bash`, `/usr/bin/env -S bash -e` →
 * `bash`). A relative interpreter (`#!bash`) yields `undefined`: the kernel
 * would resolve it against the caller's working directory, not `PATH`.
 *
 * Which names count as a shell, and whether one agrees with the configured
 * dialect, are the callers' questions; this only answers "what runs".
 *
 * @internal
 */
export function shebangShell(interpreterSpec: string): string | undefined {
  const [interpreter, ...args] = interpreterSpec.trim().split(/\s+/u);
  if (!interpreter.startsWith('/')) {
    return undefined;
  }
  const name = basename(interpreter);
  if (name !== 'env') {
    return name;
  }
  const command = envCommand(args);
  return command === undefined ? undefined : basename(command);
}
