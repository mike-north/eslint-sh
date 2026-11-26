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
 * still apply (GNU `env -- FOO=1 sh` runs `sh`). The caller handles the
 * split-string option before handing this function individual operands.
 */
function envCommand(words: readonly string[]): string | undefined {
  for (let index = 0; index < words.length; index++) {
    const word = words[index];
    if (word === '--') {
      return words.slice(index + 1).find((operand) => !ENV_ASSIGNMENT.test(operand));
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
  const match = /^[ \t]*(\/[^ \t]+)(?:[ \t]+(.*))?/u.exec(interpreterSpec);
  if (match === null) {
    return undefined;
  }
  const [, interpreter, argument = ''] = match;
  const name = basename(interpreter);
  if (name !== 'env') {
    return name;
  }
  // The kernel supplies one argument. Only env's split-string form can turn
  // that argument into separate operands such as `bash` and `-e`.
  const split = /^(?:-S|--split-string=)/u.exec(argument);
  const words = argument
    .slice(split?.[0].length ?? 0)
    .split(/[ \t]+/u)
    .filter(Boolean);
  if (split === null && words.length !== 1) return undefined;
  const command = envCommand(words);
  return command === undefined ? undefined : basename(command);
}
