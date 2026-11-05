/**
 * A model of the shell's `set` option-flag syntax, shared by rules that ask
 * "which shell options does this `set` command (or this shell invocation)
 * turn on or off?".
 *
 * It knows two things and nothing else:
 *
 * - the option names `set -o` accepts in bash and POSIX sh, and the
 *   single-letter flag each one has (if any);
 * - how `set` reads its arguments: `-abc` / `+abc` flag clusters, where each
 *   `o` in a cluster consumes the next argument as a long option name;
 *   `--` and a lone `-` end option processing; and the first argument that is
 *   not a flag cluster starts the positional parameters.
 *
 * It does not resolve words. Callers pass each argument's static text, or
 * `null` for an argument whose text is not statically known; resolution is
 * the `ShellSourceCode` helpers' job.
 *
 * @see https://www.gnu.org/software/bash/manual/html_node/The-Set-Builtin.html
 * @see https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html#set
 */

/**
 * Every long option name `set -o` accepts in bash or POSIX sh, mapped to the
 * single-letter flag that toggles the same option, or `undefined` when the
 * option has no letter (and can only be spelled `-o <name>`).
 *
 * @internal
 */
const SET_OPTION_FLAGS: Readonly<Record<string, string | undefined>> = Object.freeze({
  allexport: 'a',
  braceexpand: 'B',
  emacs: undefined,
  errexit: 'e',
  errtrace: 'E',
  functrace: 'T',
  hashall: 'h',
  histexpand: 'H',
  history: undefined,
  ignoreeof: undefined,
  'interactive-comments': undefined,
  keyword: 'k',
  monitor: 'm',
  noclobber: 'C',
  noexec: 'n',
  noglob: 'f',
  nolog: undefined,
  notify: 'b',
  nounset: 'u',
  onecmd: 't',
  physical: 'P',
  pipefail: undefined,
  posix: undefined,
  privileged: 'p',
  verbose: 'v',
  vi: undefined,
  xtrace: 'x',
});

/** The long option names in {@link SET_OPTION_FLAGS}, in table order. @internal */
export const SET_OPTION_NAMES: readonly string[] = Object.freeze(Object.keys(SET_OPTION_FLAGS));

/** Single-letter flag → the long option name it toggles (the inverse of {@link SET_OPTION_FLAGS}). */
const OPTION_NAME_BY_FLAG: ReadonlyMap<string, string> = new Map(
  Object.entries(SET_OPTION_FLAGS).flatMap(([name, flag]) =>
    flag === undefined ? [] : [[flag, name] as const],
  ),
);

/**
 * One option change a `set`-style argument list asks for: turn the named
 * option on (`enable: true`, from `-x` / `-o name`) or off (`enable: false`,
 * from `+x` / `+o name`).
 *
 * @internal
 */
export interface SetOptionChange {
  /** The long option name, e.g. `errexit`. */
  readonly option: string;
  /** `true` for a `-` flag, `false` for a `+` flag. */
  readonly enable: boolean;
}

/**
 * What {@link parseSetArguments} read from an argument list.
 *
 * @internal
 */
export interface ParsedSetArguments {
  /** The option changes, in the order the shell applies them. */
  readonly changes: readonly SetOptionChange[];
  /**
   * Why option processing stopped before the end of the list, or `undefined`
   * when every argument was an option flag (or an option name an `o` consumed):
   *
   * - `operand`: an argument that is not a flag cluster (or `--`, or a lone
   *   `-`) starts the positional parameters;
   * - `unknown`: an argument's text is not statically known, so neither it nor
   *   anything after it can be read;
   * - `malformed`: a cluster names a letter `set` does not have, or an `o` has
   *   no option name after it, or names an option `set` does not have.
   */
  readonly stoppedBy: 'operand' | 'unknown' | 'malformed' | undefined;
}

/**
 * Reads a `set`-style argument list (the arguments after the command word, so
 * `["-euo", "pipefail"]` for `set -euo pipefail`) into the option changes it
 * makes, without applying them.
 *
 * Changes found before processing stops are kept: `set -e "$x"` still enables
 * `errexit`, then stops (`unknown`) at `"$x"`, whose expansion could be
 * anything. A lone `-` turns off `xtrace` and `verbose` (POSIX) and ends option
 * processing, as `--` does. A lone `+` changes nothing and does not end
 * option processing: bash and dash both read `set + -e` as `set -e`.
 *
 * @param args - Each argument's static text, or `null` when it is not static.
 * @internal
 */
export function parseSetArguments(args: readonly (string | null)[]): ParsedSetArguments {
  const changes: SetOptionChange[] = [];
  let index = 0;
  while (index < args.length) {
    const arg = args[index];
    index += 1;
    if (arg === null) return { changes, stoppedBy: 'unknown' };
    if (arg === '--') return { changes, stoppedBy: undefined };
    if (arg === '-') {
      changes.push({ option: 'xtrace', enable: false }, { option: 'verbose', enable: false });
      return { changes, stoppedBy: undefined };
    }
    if (arg === '+') continue;
    const sign = arg[0];
    if ((sign !== '-' && sign !== '+') || arg.length < 2) return { changes, stoppedBy: 'operand' };
    const enable = sign === '-';
    for (const flag of arg.slice(1)) {
      if (flag === 'o') {
        const name = index < args.length ? args[index] : undefined;
        index += 1;
        if (name === null) return { changes, stoppedBy: 'unknown' };
        if (name === undefined || !Object.hasOwn(SET_OPTION_FLAGS, name)) {
          return { changes, stoppedBy: 'malformed' };
        }
        changes.push({ option: name, enable });
        continue;
      }
      const option = OPTION_NAME_BY_FLAG.get(flag);
      if (option === undefined) return { changes, stoppedBy: 'malformed' };
      changes.push({ option, enable });
    }
  }
  return { changes, stoppedBy: undefined };
}

/**
 * Applies `changes` to `enabled` in order, so a later `+e` undoes an earlier
 * `-e`. Mutates and returns `enabled`.
 *
 * @internal
 */
export function applySetOptionChanges(
  enabled: Set<string>,
  changes: readonly SetOptionChange[],
): Set<string> {
  for (const { option, enable } of changes) {
    if (enable) enabled.add(option);
    else enabled.delete(option);
  }
  return enabled;
}

/**
 * Spells a `set` command that enables exactly `options`, preferring each
 * option's single-letter flag: the letters form one cluster (in the given
 * order), the first letterless option is attached to that cluster through a
 * trailing `o`, and any further letterless options follow as `-o <name>`.
 * So `["errexit", "nounset", "pipefail"]` is `set -euo pipefail`.
 *
 * @param options - Long option names from {@link SET_OPTION_NAMES}; at least one.
 * @internal
 */
export function formatSetCommand(options: readonly string[]): string {
  const letters = options.flatMap((option) => SET_OPTION_FLAGS[option] ?? []).join('');
  const longOnly = options.filter((option) => SET_OPTION_FLAGS[option] === undefined);
  const words = ['set'];
  let remaining = longOnly;
  if (letters.length > 0) {
    if (longOnly.length === 0) {
      words.push(`-${letters}`);
    } else {
      const [first, ...rest] = longOnly;
      words.push(`-${letters}o`, first);
      remaining = rest;
    }
  }
  for (const option of remaining) words.push('-o', option);
  return words.join(' ');
}

/**
 * The option changes the shebang line passes to the shell (read by
 * `require-strict-mode`'s `allowShebangOnly` and by
 * `compat/no-nounset-empty-array`). Only spellings the kernel hands to the shell as written
 * are read:
 *
 * - `#!/path/to/shell <word>`: the kernel passes everything after the
 *   interpreter as one argument, so exactly one flag word is read
 *   (`#!/bin/bash -eu`); more than one word (`#!/bin/bash -e -u`) arrives as a
 *   single argument the shell rejects, and counts as nothing.
 * - `#!/usr/bin/env -S <shell> <words…>`: `env -S` splits the rest into words,
 *   so every word after the shell name is read. GNU env's
 *   `--split-string=<shell> <words…>` is read the same way; macOS env supports only `-S`.
 *
 * Plain `#!/usr/bin/env <shell> <flags>` counts as nothing: without `-S`,
 * Linux passes `<shell> <flags>` to `env` as one command name.
 *
 * @internal
 */
export function shebangOptionChanges(text: string): readonly SetOptionChange[] {
  if (!text.startsWith('#!')) return [];
  const lineEnd = text.search(/\r?\n|\r/u);
  const words = text
    .slice(2, lineEnd === -1 ? undefined : lineEnd)
    .trim()
    .split(/\s+/u);
  const [interpreter = '', ...rest] = words;
  // Relative interpreters are resolved against the caller's directory, never through PATH.
  if (!interpreter.startsWith('/')) return [];
  const isEnv = interpreter.endsWith('/env');
  let flagWords: readonly string[];
  if (isEnv) {
    const [split = '', , ...shellArgs] = rest;
    // The kernel's single argument makes `--split-string bash -eu` an unknown long option.
    if (split === '-S') {
      flagWords = shellArgs;
    } else if (split.startsWith('--split-string=')) {
      // The first word carries the command when attached; an empty value puts it next.
      flagWords = rest.slice(split === '--split-string=' ? 2 : 1);
    } else {
      return [];
    }
  } else {
    if (rest.length !== 1) return [];
    flagWords = rest;
  }
  return parseSetArguments(flagWords).changes;
}
