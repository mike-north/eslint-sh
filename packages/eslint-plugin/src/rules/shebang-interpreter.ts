/**
 * Shared reading of a shebang line's interpreter, so every rule that asks
 * "which shell does this file name?" gets one answer instead of re-deriving it.
 */

import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-analysis';

const envWrapper = DEFAULT_TRANSPARENT_WRAPPERS.find((spec) => spec.names.includes('env'));
const ENV_OPTIONS_WITH_ARGUMENT = new Set([...(envWrapper?.argFlags ?? []), '-P']);
const ENV_OPTIONS_WITHOUT_ARGUMENT = new Set(
  envWrapper?.noArgFlags?.filter((flag) => flag !== '-0' && flag !== '--null'),
);
const ENV_SIGNAL_OPTIONS = /^--(?:default|ignore|block)-signal(?:=.*)?$/u;

/** A `NAME=value` word, which `env` treats as an environment assignment. */
const ENV_ASSIGNMENT = /^[^=]+=/u;

const SPLIT_ESCAPES = new Map([
  ['"', '"'],
  ["'", "'"],
  ['#', '#'],
  ['$', '$'],
  ['\\', '\\'],
  ['_', ' '],
  ['f', '\f'],
  ['n', '\n'],
  ['r', '\r'],
  ['t', '\t'],
  ['v', '\v'],
]);

/** Splits env's argument string. An expansion makes that word's value unknown. */
function splitEnvString(text: string): (string | null)[] | undefined {
  const words: (string | null)[] = [];
  let quote: '"' | "'" | undefined;
  let word: string | undefined;
  let expands = false;
  const finishWord = (): void => {
    if (word !== undefined) words.push(expands ? null : word);
    word = undefined;
    expands = false;
  };

  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    const next = text[index + 1];
    if (char === quote || (quote === undefined && (char === '"' || char === "'"))) {
      quote = quote === undefined ? char : undefined;
      word ??= '';
    } else if (char === '\\' && (quote !== "'" || next === '\\' || next === "'")) {
      index++;
      if (next === 'c' && quote === undefined) break;
      if (next === '_' && quote === undefined) {
        finishWord();
        continue;
      }
      const decoded = SPLIT_ESCAPES.get(next);
      if (decoded === undefined) return undefined;
      word = (word ?? '') + decoded;
    } else if (quote === undefined && /[ \t\n\v\f\r]/u.test(char)) {
      finishWord();
    } else if (char === '#' && word === undefined) {
      break;
    } else if (char === '$' && quote !== "'") {
      const expansion = /^\$\{[A-Za-z_][A-Za-z0-9_]*\}/u.exec(text.slice(index));
      if (expansion === null) return undefined;
      index += expansion[0].length - 1;
      word ??= '';
      expands = true;
    } else {
      word = (word ?? '') + char;
    }
  }
  if (quote !== undefined) return undefined;
  finishWord();
  return words;
}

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
function envCommand(words: readonly (string | null)[]): string | undefined {
  let index = 0;
  for (; index < words.length; index++) {
    const word = words[index];
    if (word === null) return undefined;
    if (word === '--' || word === '-') {
      index++;
      break;
    }
    if (!word.startsWith('-')) break;
    if (ENV_OPTIONS_WITHOUT_ARGUMENT.has(word) || /^-[iv]+$/u.test(word)) continue;
    if (ENV_SIGNAL_OPTIONS.test(word) || word === '--list-signal-handling') continue;
    if (ENV_OPTIONS_WITH_ARGUMENT.has(word)) {
      index++;
      continue;
    }
    if (/^-(?:[iv]*[uCP]).+/u.test(word)) continue;
    if (
      word.startsWith('--') &&
      word.includes('=') &&
      ENV_OPTIONS_WITH_ARGUMENT.has(word.slice(0, word.indexOf('=')))
    )
      continue;
    return undefined;
  }
  return (
    words.slice(index).find((operand) => operand === null || !ENV_ASSIGNMENT.test(operand)) ??
    undefined
  );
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
  const split = /^(?:-[iv]*S|--split-string=)/u.exec(argument);
  const singleArgument = argument.replace(/[ \t]+$/u, '');
  if (split === null && /[ \t]/u.test(singleArgument)) return undefined;
  const words = split === null ? [singleArgument] : splitEnvString(argument.slice(split[0].length));
  const command = words === undefined ? undefined : envCommand(words);
  return command === undefined ? undefined : basename(command);
}
