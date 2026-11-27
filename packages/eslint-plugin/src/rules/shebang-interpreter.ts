/**
 * Read the kernel's interpreter path and optional argument, then apply the GNU
 * env argument grammar when the path names env. A shebang is a shell comment.
 */

import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-analysis';

// The shared wrapper table covers ordinary options. The shebang reader handles
// GNU argv0 and signal options locally and requires env to execute a command.
const envWrapper = DEFAULT_TRANSPARENT_WRAPPERS.find((spec) => spec.names.includes('env'));
const ENV_OPTIONS_WITH_ARGUMENT = new Set([
  ...(envWrapper?.argFlags ?? []),
  '-a',
  '--argv0',
  '-S',
  '--split-string',
]);
const ENV_OPTIONS_WITHOUT_ARGUMENT = new Set([
  ...(envWrapper?.noArgFlags?.filter((flag) => flag !== '-0' && flag !== '--null') ?? []),
  '--list-signal-handling',
]);
const ENV_SIGNAL_OPTIONS = new Set(['--default-signal', '--ignore-signal', '--block-signal']);
const ENV_LONG_OPTIONS = [
  ...[...ENV_OPTIONS_WITH_ARGUMENT, ...ENV_OPTIONS_WITHOUT_ARGUMENT].filter((flag) =>
    flag.startsWith('--'),
  ),
  ...ENV_SIGNAL_OPTIONS,
  // These participate in abbreviation matching even though none can run a command.
  '--null',
  '--help',
  '--version',
];

/** GNU getopt_long gives an exact spelling priority over unique prefixes. */
function longEnvOption(prefix: string): string | undefined {
  if (ENV_LONG_OPTIONS.includes(prefix)) return prefix;
  const matches = ENV_LONG_OPTIONS.filter((flag) => flag.startsWith(prefix));
  return matches.length === 1 ? matches[0] : undefined;
}

/** The interpreter names accepted by require-shebang. @internal */
export const RECOGNIZED_SHELLS: ReadonlySet<string> = new Set([
  'bash',
  'sh',
  'dash',
  'ksh',
  'mksh',
  'zsh',
  'bats',
]);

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

interface EnvExpansion {
  readonly prefix: string;
  readonly literals: string;
  readonly mayDisappear: boolean;
}

type EnvWord = string | EnvExpansion;

function mayDisappear(word: EnvWord): boolean {
  return typeof word !== 'string' && word.mayDisappear;
}

/** A word made entirely of unquoted expansions can disappear when they are unset. */
function splitEnvString(text: string): EnvWord[] | undefined {
  const words: EnvWord[] = [];
  let quote: '"' | "'" | undefined;
  let word: string | undefined;
  let prefix: string | undefined;
  let possibleCommentAt: number | undefined;
  const finishWord = (): void => {
    if (prefix !== undefined) {
      words.push({ prefix, literals: word ?? '', mayDisappear: word === undefined });
    } else if (word !== undefined) words.push(word);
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
      if (prefix === undefined) break;
      // A set variable starts a word even when its value is empty. Validate
      // that literal-hash path, but require the command to precede any suffix
      // that would become a comment with the variable unset.
      possibleCommentAt ??= words.length;
      word = char;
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
  if (possibleCommentAt === undefined) return words;
  // With an unset variable the rest of this split vanishes. With a set variable
  // it can insert arguments before any operands left over from an outer split.
  return [...words.slice(0, possibleCommentAt), { prefix: '', literals: '', mayDisappear: false }];
}

/** Strip an option spelling that lies entirely before the first expansion. */
function attachedValue(word: EnvWord, start: number): EnvWord {
  if (typeof word === 'string') return word.slice(start);
  return {
    prefix: word.prefix.slice(start),
    literals: word.literals.slice(start),
    mayDisappear: false,
  };
}

/** The final path segment of `path` (`/usr/local/bin/bash` → `bash`). */
function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

interface EnvOptions {
  ignoreEnvironment: boolean;
  invalidUnset: boolean;
  invalidDisposition: boolean;
  /** The directory operand, or the source word when its value is dynamic. */
  directory: EnvWord | undefined;
}

interface EnvCommand {
  readonly executable: string;
  readonly directory: EnvOptions['directory'];
  readonly args: ShebangInvocation['args'];
}

interface EnvReading {
  readonly words: readonly EnvWord[];
  readonly index: number;
  readonly state: EnvOptions;
}

interface EnvArgumentChoice {
  readonly words: readonly EnvWord[];
  readonly flag: string;
  readonly argumentIndex: number;
  readonly state: EnvOptions;
}

function recordOptionArgument(
  options: EnvOptions,
  flag: string,
  argument: EnvWord,
  source = argument,
): void {
  if (flag === '-C' || flag === '--chdir') {
    // A present expansion-only field can be empty. A later -C can replace it.
    options.directory = mayDisappear(argument)
      ? ''
      : typeof argument === 'string'
        ? argument
        : source;
  }
  if (flag === '-u' || flag === '--unset') {
    const value = typeof argument === 'string' ? argument : argument.literals;
    options.invalidUnset ||= argument === '' || mayDisappear(argument) || value.includes('=');
  }
}

/**
 * Read until the command or a disappearing option argument. `--` ends
 * options, and assignments after it still apply.
 */
function readEnvCommand(reading: EnvReading): EnvCommand | EnvArgumentChoice | undefined {
  let { words, index } = reading;
  const state = { ...reading.state };
  options: for (; index < words.length; index++) {
    const word = words[index];
    const prefix = typeof word === 'string' ? word : word.prefix;
    if (typeof word !== 'string' && prefix === '') return undefined;
    if (!prefix.startsWith('-') || word === '-') break;
    if (word === '--') {
      index++;
      break;
    }

    const long = prefix.startsWith('--');
    const equals = long ? prefix.indexOf('=') : -1;
    const longValue = equals === -1 ? undefined : attachedValue(word, equals + 1);
    let flags: string[];
    if (long) {
      if (equals === -1 && typeof word !== 'string') return undefined;
      const option = longEnvOption(equals === -1 ? prefix : prefix.slice(0, equals));
      if (option === undefined) return undefined;
      if (ENV_SIGNAL_OPTIONS.has(option)) {
        if (typeof longValue === 'object') return undefined;
        if (longValue === undefined && option !== '--block-signal') {
          // A bare disposition option replaces all preceding dispositions and ignores errors.
          state.invalidDisposition = false;
        }
        for (const entry of longValue?.split(',') ?? []) {
          if (entry === '') continue;
          const signal = signalNumber(entry);
          if (signal === undefined) return undefined;
          if (option === '--block-signal') {
            if (signal === 32 || signal === 33) return undefined;
          } else {
            state.invalidDisposition ||= SIGNALS_WITHOUT_DISPOSITION.has(signal);
          }
        }
        continue;
      }
      flags = [option];
    } else {
      flags = Array.from(prefix.slice(1), (flag) => `-${flag}`);
    }

    for (let position = 0; position < flags.length; position++) {
      const flag = flags[position];
      if (ENV_OPTIONS_WITHOUT_ARGUMENT.has(flag)) {
        if (longValue !== undefined) return undefined;
        state.ignoreEnvironment ||= flag === '-i' || flag === '--ignore-environment';
        continue;
      }
      if (!ENV_OPTIONS_WITH_ARGUMENT.has(flag)) return undefined;
      const attached = long ? longValue : attachedValue(word, position + 2);
      // An empty short-option suffix would leave the next word in the argument slot.
      if (!long && typeof attached === 'object' && attached.literals === '') return undefined;
      const argument = (!long && attached === '' ? undefined : attached) ?? words.at(++index);
      if (argument === undefined) {
        return undefined;
      }
      if (flag === '-S' || flag === '--split-string') {
        // GNU discards the processed options, retains their effects, and starts
        // option parsing again with the split value followed by the unused argv.
        if (typeof argument !== 'string') return undefined;
        const split = splitEnvString(argument);
        if (split === undefined) return undefined;
        words = [...split, ...words.slice(index + 1)];
        index = -1;
        continue options;
      }
      if (mayDisappear(argument)) {
        return { words, flag, argumentIndex: index, state };
      }
      recordOptionArgument(state, flag, argument, attached === argument ? word : argument);
      continue options;
    }
    if (typeof word !== 'string') return undefined;
  }
  if (words.at(index) === '-') {
    state.ignoreEnvironment = true;
    index++;
  }
  if (
    state.directory === '' ||
    state.invalidDisposition ||
    (state.invalidUnset && !state.ignoreEnvironment)
  )
    return undefined;

  for (; index < words.length; index++) {
    const operand = words[index];
    const literals = typeof operand === 'string' ? operand : operand.literals;
    // Once getopt stops, any literal '=' guarantees an assignment, even when
    // the name is empty or its entire value comes from an expansion.
    if (!literals.includes('=')) {
      return typeof operand === 'string'
        ? {
            executable: operand,
            directory: state.directory,
            args: words.slice(index + 1).map((arg) => (typeof arg === 'string' ? arg : null)),
          }
        : undefined;
    }
  }
  return undefined;
}

function commonArguments(
  first: ShebangInvocation['args'],
  second: ShebangInvocation['args'],
): ShebangInvocation['args'] {
  let index = 0;
  while (index < first.length && index < second.length && first[index] === second[index]) index++;
  return index === first.length && index === second.length
    ? first
    : [...first.slice(0, index), null];
}

function envCommand(words: readonly EnvWord[]): EnvCommand | undefined {
  const initial: EnvOptions = {
    ignoreEnvironment: false,
    invalidUnset: false,
    invalidDisposition: false,
    directory: undefined,
  };
  const pending: EnvReading[] = [{ words, index: 0, state: initial }];
  // Distinct readings can reach the same suffix with the same options. Retain
  // each dynamic directory's identity since its literal text omits expansions.
  const seen = new Map<readonly EnvWord[], Set<string>>();
  const dynamicDirectories = new Map<EnvExpansion, number>();
  let expected: EnvCommand | undefined;
  for (let reading = pending.pop(); reading !== undefined; reading = pending.pop()) {
    const { words: argv, index, state } = reading;
    const { directory } = state;
    let directoryId: string | number | undefined;
    if (typeof directory === 'object') {
      directoryId = dynamicDirectories.get(directory) ?? dynamicDirectories.size;
      dynamicDirectories.set(directory, directoryId);
    } else {
      directoryId = directory;
    }
    const key = JSON.stringify([index, { ...state, directory: directoryId }]);
    let seenForArgv = seen.get(argv);
    if (seenForArgv === undefined) {
      seenForArgv = new Set();
      seen.set(argv, seenForArgv);
    }
    if (seenForArgv.has(key)) continue;
    seenForArgv.add(key);
    const result = readEnvCommand(reading);
    if (result === undefined) return undefined;
    if ('executable' in result) {
      if (
        expected !== undefined &&
        (result.executable !== expected.executable || result.directory !== expected.directory)
      ) {
        return undefined;
      }
      expected =
        expected === undefined
          ? result
          : { ...result, args: commonArguments(expected.args, result.args) };
      continue;
    }
    // Each successive word can fill the argument when the preceding fields disappear.
    const { words: remainingArgv } = result;
    let argumentIndex = result.argumentIndex;
    for (
      let argument = remainingArgv.at(argumentIndex);
      ;
      argument = remainingArgv.at(++argumentIndex)
    ) {
      if (argument === undefined) return undefined;
      const state = { ...result.state };
      recordOptionArgument(state, result.flag, argument);
      pending.push({ words: remainingArgv, index: argumentIndex + 1, state });
      if (!mayDisappear(argument)) break;
    }
  }
  return expected;
}

/** An interpreter selected from the kernel header. @internal */
export interface ShebangInvocation {
  readonly shell: string;
  /** Arguments before the script path. Null marks a run-time-dependent argument. */
  readonly args: readonly (string | null)[];
}

/**
 * Read the interpreter basename and its initial arguments from the text
 * after `#!`. An absolute path names the interpreter directly or, for `env`,
 * through its command operand. A relative path depends on the caller's
 * working directory.
 *
 * @internal
 */
export function readShebangInvocation(interpreterSpec: string): ShebangInvocation | undefined {
  const lf = interpreterSpec.indexOf('\n');
  const line = lf === -1 ? interpreterSpec : interpreterSpec.slice(0, lf);
  const nul = line.indexOf('\x00');
  // Linux trims space and tab at the LF boundary. An earlier NUL ends the
  // argument without trimming preceding blanks.
  const kernelLine =
    nul !== -1 ? line.slice(0, nul) : lf === -1 ? line : line.replace(/[ \t]+$/u, '');
  const match = /^[ \t]*(\/[^ \t]+)(?:[ \t]+(.*))?/su.exec(kernelLine);
  if (match === null) {
    return undefined;
  }
  const interpreter = match[1];
  const argument = match.at(2);
  const name = basename(interpreter);
  if (name !== 'env') {
    return { shell: name, args: argument === undefined ? [] : [argument] };
  }
  // Start with the single argument the kernel supplies before the script path.
  const command = argument === undefined ? undefined : envCommand([argument]);
  return command === undefined
    ? undefined
    : { shell: basename(command.executable), args: command.args };
}

/** The interpreter basename, independent of its arguments. @internal */
export function shebangShell(interpreterSpec: string): string | undefined {
  return readShebangInvocation(interpreterSpec)?.shell;
}
