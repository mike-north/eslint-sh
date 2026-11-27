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
  /** Variable names and their insertion points in the literal text. */
  readonly expansions: readonly (readonly [number, string])[];
}

type EnvWord = string | EnvExpansion;

interface EnvSplitWord {
  readonly word: EnvWord;
  /** An unset expansion can remove this field or turn the rest into a comment. */
  readonly omit: 'word' | 'split' | undefined;
}

/** A word made entirely of unquoted expansions can disappear when they are unset. */
function splitEnvString(text: string): EnvSplitWord[] | undefined {
  const words: EnvSplitWord[] = [];
  const variable = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/uy;
  let quote: '"' | "'" | undefined;
  let word: string[] | undefined;
  let expansions: [number, string][] = [];
  let possibleComment = false;
  const finishWord = (): void => {
    const literals = word?.join('') ?? '';
    if (expansions.length > 0) {
      words.push({
        word: { prefix: literals.slice(0, expansions[0][0]), literals, expansions },
        omit: possibleComment ? 'split' : word === undefined ? 'word' : undefined,
      });
    } else if (word !== undefined) words.push({ word: literals, omit: undefined });
    word = undefined;
    expansions = [];
    possibleComment = false;
  };

  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    const next = text[index + 1];
    if (char === quote || (quote === undefined && (char === '"' || char === "'"))) {
      quote = quote === undefined ? char : undefined;
      word ??= [];
    } else if (char === '\\' && (quote !== "'" || next === '\\' || next === "'")) {
      index++;
      if (next === 'c' && quote === undefined) break;
      if (next === '_' && quote === undefined) {
        finishWord();
        continue;
      }
      const decoded = SPLIT_ESCAPES.get(next);
      if (decoded === undefined) return undefined;
      (word ??= []).push(decoded);
    } else if (quote === undefined && /[ \t\n\v\f\r]/u.test(char)) {
      finishWord();
    } else if (char === '#' && word === undefined) {
      if (expansions.length === 0) break;
      // A set variable starts a word even when its value is empty.
      possibleComment = true;
      word = [char];
    } else if (char === '$' && quote !== "'") {
      variable.lastIndex = index;
      const expansion = variable.exec(text);
      if (expansion === null) return undefined;
      expansions.push([word?.length ?? 0, expansion[1]]);
      index = variable.lastIndex - 1;
    } else {
      (word ??= []).push(char);
    }
  }
  if (quote !== undefined) return undefined;
  finishWord();
  return words;
}

/** Strip an option spelling that lies entirely before the first expansion. */
function attachedValue(word: EnvWord, start: number): EnvWord {
  if (typeof word === 'string') return word.slice(start);
  return {
    prefix: word.prefix.slice(start),
    literals: word.literals.slice(start),
    expansions: word.expansions.map(([offset, name]) => [offset - start, name]),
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
  argv0Overridden: boolean;
  /** Zero denotes the current directory, an empty string is invalid, and null denotes differing readings. */
  directory: number | '' | null;
}

interface EnvCommand {
  readonly executable: string;
  readonly directory: EnvOptions['directory'];
  readonly argv0Overridden: boolean;
  readonly args: EnvArgument | null;
}

interface EnvArgument {
  readonly id: number;
  readonly wordId: number;
  readonly word: EnvWord;
  readonly size: number;
  readonly next: EnvArgument | null;
  /** Cursor to use when the word or conditional split suffix is absent. */
  readonly absent: EnvArgument | null | undefined;
}

const ENV_WORK_PER_CODE_UNIT = 64;
// Attached splits repeatedly scan a shrinking suffix. Reserve work for these
// scans and alternate readings of headers that fit in Linux's 256-byte buffer.
const ENV_KERNEL_HEADER_WORK = 16 * 256 ** 2;
const ENV_BUDGET_EXHAUSTED = new Error('GNU env shebang work budget exhausted');

/**
 * A work limit shared by all readings of one env argument. Each charge covers
 * a bounded amount of work per argument node or code unit. Charge before
 * scanning, copying, or looking up input-sized strings.
 *
 * @internal
 */
export class EnvReadBudget {
  private remaining: number;

  constructor(length: number) {
    this.remaining = Math.max(ENV_WORK_PER_CODE_UNIT * length, ENV_KERNEL_HEADER_WORK);
  }

  charge(units: number): void {
    if (units > this.remaining) throw ENV_BUDGET_EXHAUSTED;
    this.remaining -= units;
  }
}

function shellArgument(word: EnvWord): string | null {
  return typeof word === 'string' ? word : null;
}

/** Intern argument suffixes by value so a split can reuse its outer tail. */
class EnvArguments {
  private readonly budget: EnvReadBudget;
  private readonly wordsByValue = new Map<string, number>();
  private readonly argumentsByValue = new Map<string, EnvArgument>();
  private readonly splits = new Map<string, readonly EnvSplitWord[] | undefined>();
  private readonly shellSuffixes = new Map<EnvArgument, number>();
  private readonly shellIdsByArgument = new Map<string | null, Map<number, number>>();
  private nextShellId = 2;

  constructor(budget: EnvReadBudget) {
    this.budget = budget;
  }

  prepend(word: EnvWord, next: EnvArgument | null, absent?: EnvArgument | null): EnvArgument {
    // Charge before serializing the word, including any expansion records.
    let size = typeof word === 'string' ? word.length : word.prefix.length + word.literals.length;
    this.budget.charge(size + 1);
    if (typeof word !== 'string') {
      for (const [, name] of word.expansions) {
        const units = name.length + 1;
        this.budget.charge(units);
        size += units;
      }
    }
    const wordKey = JSON.stringify(word);
    const wordId = this.wordsByValue.get(wordKey) ?? this.wordsByValue.size + 1;
    this.wordsByValue.set(wordKey, wordId);
    const key = JSON.stringify([wordId, next?.id ?? 0, absent === null ? 0 : absent?.id]);
    const existing = this.argumentsByValue.get(key);
    if (existing !== undefined) return existing;
    const argument = { id: this.argumentsByValue.size + 1, wordId, word, size, next, absent };
    this.argumentsByValue.set(key, argument);
    return argument;
  }

  split(text: string, tail: EnvArgument | null): EnvArgument | null | undefined {
    this.budget.charge(text.length + 1);
    if (!this.splits.has(text)) this.splits.set(text, splitEnvString(text));
    const words = this.splits.get(text);
    if (words === undefined) return undefined;
    let args = tail;
    for (let index = words.length - 1; index >= 0; index--) {
      const { word, omit } = words[index];
      args = this.prepend(word, args, omit === 'split' ? tail : omit === 'word' ? args : undefined);
    }
    return args;
  }

  /** Intern the shell's view of each shared suffix once, without flattening it. */
  shellSuffixId(tail: EnvArgument | null): number {
    const pending: EnvArgument[] = [];
    let id = 0;
    for (let arg = tail; arg !== null; arg = arg.next) {
      this.budget.charge(1);
      if (arg.absent !== undefined) {
        id = 1; // The remaining argv can change length.
        break;
      }
      const cached = this.shellSuffixes.get(arg);
      if (cached !== undefined) {
        id = cached;
        break;
      }
      pending.push(arg);
    }
    for (let index = pending.length - 1; index >= 0; index--) {
      const arg = pending[index];
      this.budget.charge(arg.size + 1);
      const value = shellArgument(arg.word);
      let idsByTail = this.shellIdsByArgument.get(value);
      if (idsByTail === undefined) {
        idsByTail = new Map();
        this.shellIdsByArgument.set(value, idsByTail);
      }
      const suffix = id;
      id = idsByTail.get(suffix) ?? this.nextShellId++;
      idsByTail.set(suffix, id);
      this.shellSuffixes.set(arg, id);
    }
    return id;
  }
}

interface EnvReading {
  readonly args: EnvArgument | null;
  readonly state: EnvOptions;
  /** A flag spelling here means the next argument supplies that flag's value. */
  readonly mode: string;
}

function readEnvOption(
  args: EnvArgument,
  initial: EnvOptions,
  argumentsByValue: EnvArguments,
): EnvReading | undefined {
  const { word, next } = args;
  const prefix = typeof word === 'string' ? word : word.prefix;
  const state = { ...initial };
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
      return { args: next, state, mode: 'options' };
    }
    flags = [option];
  } else {
    flags = Array.from(prefix.slice(1), (flag) => '-' + flag);
  }

  for (let position = 0; position < flags.length; position++) {
    const flag = flags[position];
    if (ENV_OPTIONS_WITHOUT_ARGUMENT.has(flag)) {
      if (longValue !== undefined) return undefined;
      if (flag === '-i' || flag === '--ignore-environment') {
        state.ignoreEnvironment = true;
        state.invalidUnset = false;
      }
      continue;
    }
    if (!ENV_OPTIONS_WITH_ARGUMENT.has(flag)) return undefined;
    const attached = long ? longValue : attachedValue(word, position + 2);
    if (attached === undefined || (!long && attached === '')) {
      return { args: next, state, mode: flag };
    }
    // An empty short-option suffix leaves the next word in the argument slot.
    const absent =
      !long && typeof attached === 'object' && attached.literals === '' ? next : undefined;
    return { args: argumentsByValue.prepend(attached, next, absent), state, mode: flag };
  }
  return typeof word === 'string' ? { args: next, state, mode: 'options' } : undefined;
}

function readEnvOperand(
  args: EnvArgument,
  state: EnvOptions,
  first: boolean,
): EnvCommand | EnvReading | undefined {
  const { word, next } = args;
  if (first && word === '-') {
    return {
      args: next,
      state: { ...state, ignoreEnvironment: true, invalidUnset: false },
      mode: 'assignments',
    };
  }
  if (
    state.directory === '' ||
    state.directory === null ||
    state.invalidDisposition ||
    state.invalidUnset
  ) {
    return undefined;
  }
  // Any literal '=' guarantees an assignment once getopt has stopped.
  if ((typeof word === 'string' ? word : word.literals).includes('=')) {
    return { args: next, state, mode: 'assignments' };
  }
  if (typeof word !== 'string') return undefined;
  return {
    executable: word,
    directory: state.directory,
    argv0Overridden: state.argv0Overridden,
    args: next,
  };
}

function shellArguments(
  tail: EnvArgument | null,
  budget: EnvReadBudget,
): ShebangInvocation['args'] {
  const shellArgs: (string | null)[] = [];
  for (let arg = tail; arg !== null; arg = arg.next) {
    budget.charge(arg.size + 1);
    if (arg.absent !== undefined) {
      shellArgs.push(null);
      break;
    }
    shellArgs.push(shellArgument(arg.word));
  }
  return shellArgs;
}

function readEnvArgument(
  args: EnvArgument,
  state: EnvOptions,
  flag: string,
  argumentsByValue: EnvArguments,
): EnvReading | undefined {
  const { word, next } = args;
  if (flag === '-S' || flag === '--split-string') {
    // GNU restarts getopt with the split value followed by its unused argv.
    if (typeof word !== 'string') return undefined;
    const split = argumentsByValue.split(word, next);
    return split === undefined ? undefined : { args: split, state, mode: 'options' };
  }
  const updated = { ...state };
  if (flag === '-a' || flag === '--argv0') updated.argv0Overridden = true;
  if (flag === '-C' || flag === '--chdir') {
    const literals = typeof word === 'string' ? word : word.literals;
    updated.directory = word === '.' ? 0 : literals === '' ? '' : args.wordId;
  }
  if (!state.ignoreEnvironment && (flag === '-u' || flag === '--unset')) {
    // An expansion can supply '=' even when the name has literal text.
    updated.invalidUnset ||= typeof word !== 'string' || word === '' || word.includes('=');
  }
  return { args: next, state: updated, mode: 'options' };
}

function readEnvWord(
  args: EnvArgument,
  { state, mode }: EnvReading,
  argumentsByValue: EnvArguments,
): EnvCommand | EnvReading | undefined {
  if (mode === 'options') {
    const { word } = args;
    if (word === '--') return { args: args.next, state, mode: 'operands' };
    const prefix = typeof word === 'string' ? word : word.prefix;
    if (typeof word !== 'string' && prefix === '') return undefined;
    if (prefix.startsWith('-') && word !== '-') return readEnvOption(args, state, argumentsByValue);
    return readEnvOperand(args, state, true);
  }
  if (mode === 'operands' || mode === 'assignments') {
    return readEnvOperand(args, state, mode === 'operands');
  }
  return readEnvArgument(args, state, mode, argumentsByValue);
}

function envCommand(argument: string): ShebangInvocation | undefined {
  const budget = new EnvReadBudget(argument.length);
  try {
    return readEnvCommand(argument, budget);
  } catch (error) {
    if (error === ENV_BUDGET_EXHAUSTED) return undefined;
    throw error;
  }
}

function readEnvCommand(argument: string, budget: EnvReadBudget): ShebangInvocation | undefined {
  const initial: EnvOptions = {
    ignoreEnvironment: false,
    invalidUnset: false,
    invalidDisposition: false,
    argv0Overridden: false,
    directory: 0,
  };
  const argumentsByValue = new EnvArguments(budget);
  const pending: EnvReading[] = [
    { args: argumentsByValue.prepend(argument, null), state: initial, mode: 'options' },
  ];
  // Only the last -C takes effect. Merge incoming directories at the same
  // cursor so the suffix can erase their differences with an overwrite.
  const seen = new Map<string, EnvOptions['directory']>();
  let expected: EnvCommand | undefined;
  let argsAgree = true;
  let argv0Overridden = false;
  let chdirRequested = false;
  for (let reading = pending.pop(); reading !== undefined; reading = pending.pop()) {
    budget.charge(1);
    const { args, mode } = reading;
    let { state } = reading;
    if (args === null) return undefined;
    // Record use of -C independently of the effective directory. A later
    // override or a merged reading can erase the directory's earlier value.
    chdirRequested ||= mode === '-C' || mode === '--chdir';
    const key = JSON.stringify([
      args.id,
      mode,
      state.ignoreEnvironment,
      state.invalidUnset,
      state.invalidDisposition,
      state.argv0Overridden,
    ]);
    const previousDirectory = seen.get(key);
    if (previousDirectory === state.directory || previousDirectory === null) continue;
    if (previousDirectory !== undefined) state = { ...state, directory: null };
    seen.set(key, state.directory);

    // Reading a word can scan its option spelling, split a signal list, or
    // copy an attached expansion. Charge its full size before those steps.
    budget.charge(args.size + 1);
    if (args.absent !== undefined) pending.push({ args: args.absent, mode, state });
    const result = readEnvWord(args, { args, mode, state }, argumentsByValue);
    if (result === undefined) return undefined;
    if ('mode' in result) {
      pending.push(result);
      continue;
    }
    argv0Overridden ||= result.argv0Overridden;
    if (expected === undefined) {
      expected = result;
      continue;
    }
    if (result.executable !== expected.executable || result.directory !== expected.directory) {
      return undefined;
    }
    if (argsAgree && expected.args !== result.args) {
      argsAgree =
        argumentsByValue.shellSuffixId(expected.args) ===
        argumentsByValue.shellSuffixId(result.args);
    }
  }
  if (expected === undefined) return undefined;
  return {
    shell: basename(expected.executable),
    ...(chdirRequested ? { chdirRequested: true } : {}),
    ...(argv0Overridden ? { argv0Overridden: true } : {}),
    // Startup credit needs the whole argument list. Once readings disagree,
    // later readings cannot recover it.
    args: argsAgree ? shellArguments(expected.args, budget) : [null],
  };
}

/** An interpreter selected from the kernel header. @internal */
export interface ShebangInvocation {
  readonly shell: string;
  /** GNU env requested a directory change in at least one reading. */
  readonly chdirRequested?: true;
  /** GNU env can change the executable's startup identity independently of its path. */
  readonly argv0Overridden?: true;
  /** Arguments before the kernel-supplied script path. Null marks uncertainty. */
  readonly args: readonly (string | null)[];
}

/** Apply the kernel's LF, NUL, and blank handling to the physical header. @internal */
export function kernelShebangLine(text: string): string {
  for (let end = 0; end < text.length; end++) {
    // A NUL ends the argument without trimming preceding spaces or tabs.
    if (text[end] === '\x00') return text.slice(0, end);
    if (text[end] !== '\n') continue;
    while (end > 0 && (text[end - 1] === ' ' || text[end - 1] === '\t')) end--;
    return text.slice(0, end);
  }
  return text;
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
  const match = /^[ \t]*(\/[^ \t]+)(?:[ \t]+(.*))?/su.exec(kernelShebangLine(interpreterSpec));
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
  return argument === undefined ? undefined : envCommand(argument);
}

/** The interpreter basename, independent of its arguments. @internal */
export function shebangShell(interpreterSpec: string): string | undefined {
  return readShebangInvocation(interpreterSpec)?.shell;
}
