/**
 * A model of the shell's `set` option-flag syntax, shared by rules that ask
 * "which options does this `set` command turn on or off?". Shebangs for named
 * Bash and dash use their startup grammars over the interpreter's arguments.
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

import {
  DYNAMIC_SHEBANG_ARGUMENT,
  readShebangInvocation,
  type ShebangArgument,
} from './shebang-interpreter.js';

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

// Startup options in Bash 5.3 and dash 0.5.12 with pipefail.
// Bash: shell.c, flags.c, builtins/set.def and builtins/shopt.def.
// dash: src/options.c and the privileged-mode startup option.
const DASH_STARTUP_OPTIONS = new Map<string, string | undefined>([
  ['errexit', 'e'],
  ['noglob', 'f'],
  ['ignoreeof', 'I'],
  ['interactive', 'i'],
  ['monitor', 'm'],
  ['noexec', 'n'],
  ['stdin', 's'],
  ['xtrace', 'x'],
  ['verbose', 'v'],
  ['vi', 'V'],
  ['emacs', 'E'],
  ['noclobber', 'C'],
  ['allexport', 'a'],
  ['notify', 'b'],
  ['nounset', 'u'],
  ['privileged', 'p'],
  ['nolog', undefined],
  ['pipefail', undefined],
  ['debug', undefined],
]);

const DASH_STARTUP_NAMES = new Map(
  Array.from(DASH_STARTUP_OPTIONS).flatMap(([name, flag]) =>
    flag === undefined ? [] : [[flag, name] as const],
  ),
);

// Bash reads these options before its short option pass.
const BASH_LEADING_OPTIONS = new Set([
  'init-file',
  'noediting',
  'noprofile',
  'norc',
  'posix',
  'rcfile',
  'restricted',
  'verbose',
]);

// Other exact shopt names provide only legacy credit for the script flags.
const BASH_SHOPT_NAMES = new Set(
  (
    'array_expand_once assoc_expand_once autocd bash_source_fullpath cdable_vars cdspell ' +
    'checkhash checkjobs checkwinsize cmdhist compat31 compat32 compat40 compat41 compat42 ' +
    'compat43 compat44 complete_fullquote direxpand dirspell dotglob execfail expand_aliases ' +
    'extdebug extglob extquote failglob force_fignore globasciiranges globskipdots globstar ' +
    'gnu_errfmt histappend histreedit histverify hostcomplete huponexit inherit_errexit ' +
    'interactive_comments lastpipe lithist localvar_inherit localvar_unset login_shell mailwarn ' +
    'no_empty_cmd_completion nocaseglob nocasematch noexpand_translation nullglob patsub_replacement ' +
    'progcomp progcomp_alias promptvars restricted_shell shift_verbose sourcepath varredir_close xpg_echo'
  ).split(' '),
);

type StartupShell = 'bash' | 'dash' | 'ksh' | 'mksh' | 'zsh' | 'posix';

// These grammars consume an attached name after -o/+o. Each value lists
// the signs that can precede a hyphen in a standalone named option.
const ATTACHED_STARTUP_NAMES: Readonly<Partial<Record<StartupShell, string>>> = {
  ksh: '-',
  mksh: '',
  zsh: '-+',
};

const POSIX_STARTUP_FLAGS = 'abCefmnuvx';
const POSIX_STARTUP_NAMES = new Set([
  'allexport',
  'errexit',
  'ignoreeof',
  'monitor',
  'noclobber',
  'noglob',
  'noexec',
  'nolog',
  'notify',
  'nounset',
  'verbose',
  'vi',
  'xtrace',
]);
const KORN_STARTUP_NAMES = [
  ...POSIX_STARTUP_NAMES,
  'braceexpand',
  'emacs',
  'gmacs',
  'interactive',
  'markdirs',
  'pipefail',
  'posix',
  'privileged',
  'restricted',
  'trackall',
  'viraw',
  'bgnice',
];
const KSH_STARTUP_NAMES = new Set([
  ...KORN_STARTUP_NAMES,
  'backslashctrl',
  'functrace',
  'globcasedetect',
  'globstar',
  'histexpand',
  'histreedit',
  'histverify',
  'letoctal',
  'login_shell',
  'multiline',
  'rc',
  'showme',
]);
const MKSH_STARTUP_NAMES = new Set([
  ...KORN_STARTUP_NAMES,
  'asis',
  'inherit-xtrace',
  'login',
  'nohup',
  'physical',
  'sh',
  'stdin',
  'utf8-mode',
  'vi-esccomplete',
  'vi-tabcomplete',
]);
const KSH_STARTUP_FLAGS = 'BCEGHabefhiklmnprtuvx';
const MKSH_STARTUP_FLAGS = 'CUXabefhiklmnpruvx';

const ZSH_STARTUP_FLAGS = new Map(
  Object.entries({
    '5': 'notify',
    '7': 'ignoreeof',
    C: 'noclobber',
    F: 'noglob',
    I: 'ignorebraces',
    K: 'nohistexpand',
    a: 'allexport',
    e: 'errexit',
    k: 'interactivecomments',
    m: 'monitor',
    n: 'noexec',
    p: 'privileged',
    t: 'onecmd',
    u: 'nounset',
    v: 'verbose',
    w: 'physical',
    x: 'xtrace',
  }),
);
const ZSH_OTHER_FLAGS = '01234689BDEGHJLMNOPQRSTUVWXYZdfghilry';
const ZSH_STARTUP_NAMES = new Set([
  'allexport',
  'braceexpand',
  'emacs',
  'errexit',
  'extendedglob',
  'hashall',
  'histexpand',
  'ignoreeof',
  'monitor',
  'noclobber',
  'noexec',
  'noglob',
  'nolog',
  'notify',
  'nounset',
  'onecmd',
  'physical',
  'pipefail',
  'privileged',
  'rcs',
  'restricted',
  'verbose',
  'vi',
  'xtrace',
  'sh_option_letters',
]);
const ZSH_ALIASES = new Map([
  ['banghist', 'histexpand'],
  ['chaselinks', 'physical'],
  ['hashcmds', 'hashall'],
  ['hash_cmds', 'hashall'],
  ['interactivecomments', 'interactive-comments'],
  ['shinstdin', 'stdin'],
  ['shin_stdin', 'stdin'],
  ['stdin', 'stdin'],
  ['singlecommand', 'onecmd'],
]);
const ZSH_INVERSES = new Map([
  ['clobber', 'noclobber'],
  ['exec', 'noexec'],
  ['glob', 'noglob'],
  ['ignorebraces', 'braceexpand'],
  ['log', 'nolog'],
  ['no_errexit', 'errexit'],
  ['noerrexit', 'errexit'],
  ['nohistexpand', 'histexpand'],
  ['unset', 'nounset'],
]);
const KSH_INVERSES = new Map([
  ['clobber', 'noclobber'],
  ['exec', 'noexec'],
  ['glob', 'noglob'],
  ['log', 'nolog'],
  ['unset', 'nounset'],
  ['no-errexit', 'errexit'],
]);
const KSH_NEGATED_NAMES = new Map([
  ['no-clobber', 'noclobber'],
  ['no-glob', 'noglob'],
]);
const EDITING_MODES = new Set(['vi', 'emacs', 'gmacs']);

interface StartupOption extends SetOptionChange {
  readonly legacyOnly?: true;
}

function namedStartupOption(
  shell: StartupShell,
  name: string,
  enable: boolean,
  long: boolean,
): StartupOption | undefined {
  switch (shell) {
    case 'bash':
      return Object.hasOwn(SET_OPTION_FLAGS, name) ? { option: name, enable } : undefined;
    case 'dash':
      return DASH_STARTUP_OPTIONS.has(name) ? { option: name, enable } : undefined;
    case 'ksh': {
      if (name === 'pipe_fail' || name === 'pipe-fail' || (long && name === 'pipe')) {
        return { option: 'pipefail', enable, legacyOnly: true };
      }
      const negated = KSH_NEGATED_NAMES.get(name);
      if (negated !== undefined) return { option: negated, enable };
      const inverted = KSH_INVERSES.get(name);
      if (inverted !== undefined) return { option: inverted, enable: !enable };
      if (!KSH_STARTUP_NAMES.has(name)) return undefined;
      return { option: name === 'trackall' ? 'hashall' : name, enable };
    }
    case 'mksh':
      return MKSH_STARTUP_NAMES.has(name)
        ? { option: name === 'trackall' ? 'hashall' : name, enable }
        : undefined;
    case 'zsh': {
      if (name === 'pipe_fail') return { option: 'pipefail', enable, legacyOnly: true };
      const inverse = long && name === 'no-errexit' ? 'errexit' : ZSH_INVERSES.get(name);
      if (inverse !== undefined) return { option: inverse, enable: !enable };
      const alias = ZSH_ALIASES.get(name);
      if (alias !== undefined) return { option: alias, enable };
      return ZSH_STARTUP_NAMES.has(name) ? { option: name, enable } : undefined;
    }
    default:
      return POSIX_STARTUP_NAMES.has(name) ? { option: name, enable } : undefined;
  }
}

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

interface StartupCredit {
  readonly enabled: ReadonlySet<string>;
  readonly legacyOnly: boolean;
}

type StartupReading = StartupCredit | 'unknown' | 'blocked';

function unmodeledStartupName(
  shell: StartupShell,
  name: string,
  long: boolean,
): 'unknown' | 'blocked' {
  if (shell === 'bash' || shell === 'dash') return 'blocked';
  if (shell === 'ksh' && (name === 'no-noglob' || name === 'no-noclobber' || name === 'stdin'))
    return 'blocked';
  if (shell === 'zsh') {
    if (!long && (name === 'keyword' || name === 'no-errexit')) return 'blocked';
    if (name.replaceAll(/[-_]/gu, '').length < 2) return 'blocked';
  }
  return 'unknown';
}

function isStartupOperand(arg: ShebangArgument | undefined): boolean {
  return typeof arg === 'string' && !arg.startsWith('-') && !arg.startsWith('+');
}

/** A valid prefix alone cannot prove what the interpreter does with the file. */
function startupReading(args: readonly ShebangArgument[], shell: StartupShell): StartupReading {
  const enabled = new Set<string>();
  const korn = shell === 'ksh' || shell === 'mksh';
  const longOptionSigns = ATTACHED_STARTUP_NAMES[shell];
  let index = 0;
  let readsStdin = false;
  let rcfile = false;
  let interactive = false;
  let restricted = false;
  // ash retains the portable legacy subset without a native startup table.
  let legacyOnly = shell === 'posix';
  let braceExpansionMasked = false;
  let invariantZshLettersOnly = false;
  if (shell === 'bash') {
    for (let arg = args.at(index); typeof arg === 'string'; arg = args.at(index)) {
      if (!arg.startsWith('-')) break;
      const flag = arg.slice(arg.startsWith('--') ? 2 : 1);
      if (!BASH_LEADING_OPTIONS.has(flag)) break;
      index++;
      if (flag === 'init-file' || flag === 'rcfile') {
        const filename = args.at(index++);
        if (typeof filename !== 'string' && filename !== DYNAMIC_SHEBANG_ARGUMENT) return 'blocked';
        rcfile = true;
      }
      if (flag === 'restricted') {
        restricted = true;
        legacyOnly = true;
      }
      if (flag === 'posix' || flag === 'verbose') enabled.add(flag);
    }
  }

  while (index < args.length) {
    const arg = args[index++];
    if (typeof arg !== 'string') return 'blocked';
    if (shell === 'ksh' && (arg === '-' || arg === '+')) {
      enabled.delete('xtrace');
      enabled.delete('verbose');
      break;
    }
    if (arg === '-' || arg === '--') break;
    if ((shell === 'ksh' && arg === '++') || (shell === 'zsh' && arg === '+-')) break;
    if (arg === '+') {
      if (shell === 'mksh' || shell === 'zsh') break;
      if (shell === 'posix') return 'unknown';
      continue;
    }
    const sign = arg[0];
    if (sign !== '-' && sign !== '+') return 'blocked';
    const enable = sign === '-';
    const flags = arg.slice(1);
    let endOptions = false;
    for (let offset = 0; offset < flags.length; offset++) {
      const flag = flags[offset];
      let change: StartupOption | undefined;
      const long = offset === 0 && flag === '-' && longOptionSigns?.includes(sign) === true;
      if (flag === 'o' || (shell === 'bash' && flag === 'O') || long) {
        const inline = longOptionSigns === undefined ? '' : flags.slice(offset + 1);
        const name = long ? inline : inline || args.at(index++);
        if (typeof name !== 'string') return 'blocked';
        if (flag === 'O') {
          if (!BASH_SHOPT_NAMES.has(name)) return 'blocked';
          legacyOnly ||= name !== 'extglob';
          continue;
        }
        change = namedStartupOption(shell, name, enable, long);
        if (longOptionSigns !== undefined) offset = flags.length;
        if (change === undefined) {
          // -o consumes exactly one name. A following operand selects another
          // script regardless of whether the shell accepts that name.
          if (!long && isStartupOperand(args.at(index))) return 'blocked';
          return unmodeledStartupName(shell, name, long);
        }
      } else if (flag === 'c') {
        return 'blocked';
      } else if (flag === 's') {
        if (shell === 'posix') return 'blocked';
        readsStdin = shell === 'bash' || enable;
        continue;
      } else if (flag === 'i' && shell !== 'posix') {
        interactive = enable;
        legacyOnly ||= enable;
        continue;
      } else if (flag === 'r' && shell !== 'dash' && shell !== 'posix') {
        if (!enable && restricted) return shell === 'bash' ? 'blocked' : 'unknown';
        restricted ||= enable;
        legacyOnly = true;
        continue;
      } else if (shell === 'zsh') {
        if (flag === '-' && offset === flags.length - 1) {
          endOptions = true;
          break;
        }
        if (invariantZshLettersOnly && !'Caemnptuvx'.includes(flag)) {
          if (offset === flags.length - 1 && isStartupOperand(args.at(index))) return 'blocked';
          return 'unknown';
        }
        if (flag === 'b') {
          endOptions = true;
          continue;
        }
        if (' \t\v\f\r\n'.includes(flag) && /^[ \t\v\f\r\n]+$/u.test(flags.slice(offset))) break;
        if (ZSH_OTHER_FLAGS.includes(flag)) continue;
        const name = ZSH_STARTUP_FLAGS.get(flag);
        if (name !== undefined) change = namedStartupOption(shell, name, enable, false);
      } else {
        if (shell === 'ksh') {
          if (!enable && flag === '-') continue;
          if (flag === 'E') {
            legacyOnly = true;
            continue;
          }
        }
        if (shell === 'posix' && !POSIX_STARTUP_FLAGS.includes(flag)) return 'unknown';
        if (shell === 'ksh' && !KSH_STARTUP_FLAGS.includes(flag)) return 'blocked';
        if (shell === 'mksh' && !MKSH_STARTUP_FLAGS.includes(flag)) return 'blocked';
        const option =
          shell === 'dash' ? DASH_STARTUP_NAMES.get(flag) : OPTION_NAME_BY_FLAG.get(flag);
        if (option === undefined && korn) continue;
        if (option !== undefined) change = { option, enable };
      }
      if (change === undefined) return flag === 'l' ? 'unknown' : 'blocked';
      legacyOnly ||= change.legacyOnly === true;
      const { option, enable: on } = change;
      if (option === 'stdin') {
        readsStdin = on;
        continue;
      }
      if (option === 'restricted') {
        if (!on && restricted) return 'unknown';
        restricted ||= on;
        legacyOnly = true;
        continue;
      }
      if (option === 'sh_option_letters') {
        // After an alternate-letter switch, only read flags shared by both
        // modes. That proves legacy credit without inferring alternate effects.
        invariantZshLettersOnly = on;
        legacyOnly = true;
        continue;
      }
      if (option === 'privileged') {
        legacyOnly = true;
        if (korn || shell === 'posix') continue;
      }
      if (option === 'posix' && korn) {
        legacyOnly = true;
        // POSIX mode can mask an explicit brace expansion flag. Only ksh93
        // restores it on leaving POSIX mode, and it still needs legacy credit.
        if (on || shell === 'ksh') braceExpansionMasked = on;
      }
      if (option === 'braceexpand') braceExpansionMasked = false;
      if (EDITING_MODES.has(option)) {
        legacyOnly = true;
        if (shell === 'bash' || shell === 'posix') continue;
        if ((korn && on) || shell === 'zsh') {
          enabled.delete('vi');
          enabled.delete('emacs');
        }
        if (shell === 'zsh' && !on) continue;
      }
      if (option === 'monitor' && shell !== 'ksh' && shell !== 'mksh') continue;
      if (!Object.hasOwn(SET_OPTION_FLAGS, option)) continue;
      if (on) enabled.add(option);
      else enabled.delete(option);
    }
    if (endOptions) break;
  }
  // An explicit remaining operand takes the place of the path from the kernel.
  if (readsStdin || (interactive && rcfile) || index < args.length) return 'blocked';
  if (braceExpansionMasked) enabled.delete('braceexpand');
  return { enabled, legacyOnly };
}

/** The original shebang reader supplies credit when startup syntax is unknown. */
function legacyStartupCredit(text: string): ReadonlySet<string> {
  const end = text.search(/\r?\n|\r/u);
  const [interpreter = '', ...rest] = text
    .slice(2, end === -1 ? undefined : end)
    .trim()
    .split(/\s+/u);
  const enabled = new Set<string>();
  if (!interpreter.startsWith('/')) return enabled;
  if (!interpreter.endsWith('/env')) {
    return rest.length === 1
      ? applySetOptionChanges(enabled, parseSetArguments(rest).changes)
      : enabled;
  }
  const [split = ''] = rest;
  if (split === '-S')
    return applySetOptionChanges(enabled, parseSetArguments(rest.slice(2)).changes);
  if (split.startsWith('--split-string=')) {
    const args = rest.slice(split === '--split-string=' ? 2 : 1);
    return applySetOptionChanges(enabled, parseSetArguments(args).changes);
  }
  return enabled;
}

function startupReadings(shell: string, args: readonly ShebangArgument[]) {
  switch (shell) {
    case 'sh':
      return [startupReading(args, 'bash'), startupReading(args, 'dash')];
    case 'bash':
    case 'dash':
    case 'ksh':
    case 'mksh':
    case 'zsh':
      return [startupReading(args, shell)];
    case 'ash':
      return [startupReading(args, 'posix')];
    default:
      return [];
  }
}

/**
 * Add credit only for a validated startup of this file. Unknown syntax keeps
 * the original reader's credit. A known rejection or alternate input blocks it.
 *
 * @internal
 */
export function shebangOptionChanges(text: string): readonly SetOptionChange[] {
  if (!text.startsWith('#!')) return [];
  const invocation = readShebangInvocation(text.slice(2));
  if (invocation === undefined || invocation.argv0Overridden === true) return [];
  const readings = startupReadings(invocation.shell, invocation.args);
  if (readings.every((reading) => reading === 'blocked')) return [];
  const validated = readings.filter((reading) => typeof reading !== 'string');
  const first = validated[0];
  // For sh, disagreement between the possible implementations calls for the
  // same legacy fallback as a spelling outside the closed grammar.
  if (
    validated.length !== readings.length ||
    validated.some(
      ({ enabled }) =>
        enabled.size !== first.enabled.size ||
        [...enabled].some((option) => !first.enabled.has(option)),
    )
  ) {
    return [...legacyStartupCredit(text)].map((option) => ({ option, enable: true }));
  }
  const legacy = validated.some((reading) => reading.legacyOnly)
    ? legacyStartupCredit(text)
    : undefined;
  return [...first.enabled]
    .filter((option) => legacy === undefined || legacy.has(option))
    .map((option) => ({ option, enable: true }));
}
