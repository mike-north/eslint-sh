/**
 * Shared reading of a shebang line's interpreter, so every rule that asks
 * "which shell does this file name?" gets one answer instead of re-deriving it.
 */

const ENV_LONG_OPTIONS = new Map([
  ['--argv0', 'a'],
  ['--chdir', 'C'],
  ['--unset', 'u'],
  ['--ignore-environment', 'i'],
  ['--debug', 'v'],
]);
const ENV_OPTIONS_WITH_ARGUMENT = new Set(['a', 'C', 'u']);
const ENV_SIGNAL_OPTIONS = new Set(['--default-signal', '--ignore-signal', '--block-signal']);

/** Linux signal names in numeric order, starting at signal 1. */
const SIGNAL_NAMES = (
  'HUP INT QUIT ILL TRAP ABRT BUS FPE KILL USR1 SEGV USR2 PIPE ALRM TERM STKFLT CHLD CONT ' +
  'STOP TSTP TTIN TTOU URG XCPU XFSZ VTALRM PROF WINCH IO PWR SYS'
).split(' ');
const SIGNAL_ALIASES = new Map([
  ['IOT', 'ABRT'],
  ['CLD', 'CHLD'],
  ['POLL', 'IO'],
]);
const SIGNALS_WITHOUT_DISPOSITION = new Set([9, 19, 32, 33]);

/** GNU operand2sig accepts both signal numbers and shell exit statuses. */
function signalNumber(operand: string): number | undefined {
  const uppercase = operand.replace(/[a-z]/gu, (char) => char.toUpperCase());
  const signal = uppercase.replace(/^SIG/u, '');
  if (/^[0-9]+$/u.test(signal)) {
    const number = Number(signal);
    if (number > 0x7fffffff) return undefined;
    const decoded = signal === uppercase ? number & (number >= 0xff ? 0xff : 0x7f) : number;
    return decoded >= 1 && decoded <= 64 ? decoded : undefined;
  }
  const realtime = /^(RTMIN|RTMAX)(?:[ \t\n\v\f\r]*([+-]?[0-9]+))?$/u.exec(signal);
  if (realtime !== null) {
    const offset = Number(realtime.at(2) ?? '0');
    const number = (realtime[1] === 'RTMIN' ? 34 : 64) + offset;
    return number >= 34 && number <= 64 ? number : undefined;
  }
  const number = SIGNAL_NAMES.indexOf(SIGNAL_ALIASES.get(signal) ?? signal) + 1;
  return number === 0 ? undefined : number;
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

type EnvWord = string | { readonly prefix: string; readonly mayDisappear: boolean };

/** A word made entirely of unquoted expansions can disappear when they are unset. */
function splitEnvString(text: string): EnvWord[] | undefined {
  const words: EnvWord[] = [];
  let quote: '"' | "'" | undefined;
  let word: string | undefined;
  let prefix: string | undefined;
  const finishWord = (): void => {
    if (prefix !== undefined) words.push({ prefix, mayDisappear: word === undefined });
    else if (word !== undefined) words.push(word);
    word = undefined;
    prefix = undefined;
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
      prefix ??= word ?? '';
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
function envCommand(words: readonly EnvWord[], ignoreEnvironment: boolean): string | undefined {
  let index = 0;
  let emptyDirectory = false;
  let invalidUnset = false;
  let invalidDisposition = false;
  for (; index < words.length; index++) {
    const word = words[index];
    const prefix = typeof word === 'string' ? word : word.prefix;
    if (!prefix.startsWith('-') || word === '-') break;
    if (typeof word !== 'string') return undefined;
    if (word === '--') {
      index++;
      break;
    }
    if (word === '--list-signal-handling') continue;

    let flags = word.slice(1);
    let attached: string | undefined;
    if (word.startsWith('--')) {
      const equals = word.indexOf('=');
      const option = equals === -1 ? word : word.slice(0, equals);
      attached = equals === -1 ? undefined : word.slice(equals + 1);
      if (ENV_SIGNAL_OPTIONS.has(option)) {
        if (attached === undefined && option !== '--block-signal') {
          // A bare disposition option replaces all preceding dispositions and ignores errors.
          invalidDisposition = false;
        }
        for (const entry of attached?.split(',') ?? []) {
          if (entry === '') continue;
          const signal = signalNumber(entry);
          if (signal === undefined) return undefined;
          if (option === '--block-signal') {
            if (signal === 32 || signal === 33) return undefined;
          } else {
            invalidDisposition ||= SIGNALS_WITHOUT_DISPOSITION.has(signal);
          }
        }
        continue;
      }
      const flag = ENV_LONG_OPTIONS.get(option);
      if (flag === undefined || (attached !== undefined && !ENV_OPTIONS_WITH_ARGUMENT.has(flag)))
        return undefined;
      flags = flag;
    }

    for (let position = 0; position < flags.length; position++) {
      const flag = flags[position];
      if (flag === 'i') {
        ignoreEnvironment = true;
        continue;
      }
      if (flag === 'v') continue;
      if (!ENV_OPTIONS_WITH_ARGUMENT.has(flag)) return undefined;
      const argument = attached ?? (flags.slice(position + 1) || words.at(++index));
      if (argument === undefined || (typeof argument !== 'string' && argument.mayDisappear))
        return undefined;
      if (flag === 'C') emptyDirectory = argument === '';
      if (flag === 'u') {
        const value = typeof argument === 'string' ? argument : argument.prefix;
        invalidUnset ||= argument === '' || value.includes('=');
      }
      break;
    }
  }
  if (words.at(index) === '-') {
    ignoreEnvironment = true;
    index++;
  }
  if (emptyDirectory || invalidDisposition || (invalidUnset && !ignoreEnvironment))
    return undefined;

  for (; index < words.length; index++) {
    const operand = words[index];
    const prefix = typeof operand === 'string' ? operand : operand.prefix;
    if (!ENV_ASSIGNMENT.test(prefix)) return typeof operand === 'string' ? operand : undefined;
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
  const split = /^(?:-([iv]*)S|--split-string=)/u.exec(argument);
  const singleArgument = argument.replace(/[ \t]+$/u, '');
  if (split === null && /[ \t]/u.test(singleArgument)) return undefined;
  const words = split === null ? [singleArgument] : splitEnvString(argument.slice(split[0].length));
  const ignoreEnvironment = split?.at(1)?.includes('i') === true;
  const command = words === undefined ? undefined : envCommand(words, ignoreEnvironment);
  return command === undefined ? undefined : basename(command);
}
