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
const ENV_SIGNAL_OPTION = /^--(?:default|ignore|block)-signal(?:=(.*))?$/u;

/** Linux signal names and aliases, independent of the platform running ESLint. */
const SIGNAL_NAMES = new Set(
  (
    'ABRT ALRM BUS CHLD CLD CONT FPE HUP ILL INT IO IOT KILL PIPE POLL PROF PWR QUIT SEGV ' +
    'STKFLT STOP SYS TERM TRAP TSTP TTIN TTOU URG USR1 USR2 VTALRM WINCH XCPU XFSZ'
  ).split(' '),
);

function isSignalSpec(operand: string): boolean {
  if (operand === '') return true; // GNU env skips empty comma-separated fields.
  if (!/^[A-Za-z0-9+-]+$/u.test(operand)) return false;
  const signal = operand.toUpperCase().replace(/^SIG/u, '');
  if (SIGNAL_NAMES.has(signal)) return true;
  if (/^[0-9]+$/u.test(signal)) {
    const number = Number(signal);
    return (number >= 1 && number <= 31) || (number >= 34 && number <= 64);
  }
  if (signal === 'RTMIN' || signal === 'RTMAX') return true;
  const offset = /^(?:RTMIN\+|RTMAX-)([0-9]+)$/u.exec(signal);
  return offset !== null && Number(offset[1]) <= 30;
}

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

type EnvWord = string | { readonly mayDisappear: boolean };

/** A word made entirely of unquoted expansions can disappear when they are unset. */
function splitEnvString(text: string): EnvWord[] | undefined {
  const words: EnvWord[] = [];
  let quote: '"' | "'" | undefined;
  let word: string | undefined;
  let expands = false;
  const finishWord = (): void => {
    if (expands) words.push({ mayDisappear: word === undefined });
    else if (word !== undefined) words.push(word);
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
function envCommand(words: readonly EnvWord[]): string | undefined {
  let index = 0;
  for (; index < words.length; index++) {
    const word = words[index];
    if (typeof word !== 'string') return undefined;
    if (word === '--' || word === '-') {
      index++;
      break;
    }
    if (!word.startsWith('-')) break;
    if (ENV_OPTIONS_WITHOUT_ARGUMENT.has(word) || /^-[iv]+$/u.test(word)) continue;
    if (word === '--list-signal-handling') continue;
    const signalOption = ENV_SIGNAL_OPTION.exec(word);
    if (signalOption !== null) {
      if (!(signalOption.at(1) ?? '').split(',').every(isSignalSpec)) return undefined;
      continue;
    }
    if (ENV_OPTIONS_WITH_ARGUMENT.has(word)) {
      const argument = words.at(++index);
      if (argument === undefined || (typeof argument !== 'string' && argument.mayDisappear))
        return undefined;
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
  for (; index < words.length; index++) {
    const operand = words[index];
    if (typeof operand !== 'string') return undefined;
    if (!ENV_ASSIGNMENT.test(operand)) return operand;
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
  const split = /^(?:-[iv]*S|--split-string=)/u.exec(argument);
  const singleArgument = argument.replace(/[ \t]+$/u, '');
  if (split === null && /[ \t]/u.test(singleArgument)) return undefined;
  const words = split === null ? [singleArgument] : splitEnvString(argument.slice(split[0].length));
  const command = words === undefined ? undefined : envCommand(words);
  return command === undefined ? undefined : basename(command);
}
