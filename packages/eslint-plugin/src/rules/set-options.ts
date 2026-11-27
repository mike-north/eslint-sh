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
  RECOGNIZED_SHELLS,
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

const BASH_LONG_FLAGS = new Set([
  'debug',
  'debugger',
  'dump-po-strings',
  'dump-strings',
  'help',
  'init-file',
  'login',
  'noediting',
  'noprofile',
  'norc',
  'posix',
  'pretty-print',
  'rcfile',
  'restricted',
  'verbose',
  'version',
]);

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

type StartupShell = 'bash' | 'dash' | 'sh' | 'posix' | 'ksh' | 'mksh' | 'zsh';

// These shells take the rest of the word after -o or +o as the option name.
// Each value lists the signs allowed before a hyphen in a standalone named
// option. mksh supports attached -o names without a standalone long form.
const ATTACHED_STARTUP_NAMES: Readonly<Partial<Record<StartupShell, string>>> = {
  ksh: '-',
  mksh: '',
  zsh: '-+',
};

// Shared startup spellings for shells without a dedicated option table.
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
// Korn shells use trackall for command hashing. Their startup tables differ
// on the letters for brace expansion, history expansion, and single commands.
const KORN_STARTUP_NAMES = [
  ...POSIX_STARTUP_NAMES,
  ...'braceexpand emacs gmacs interactive markdirs pipefail posix privileged restricted trackall viraw bgnice'.split(
    ' ',
  ),
];
const KSH_STARTUP_NAMES = new Set([
  ...KORN_STARTUP_NAMES,
  ...'backslashctrl clobber exec functrace glob globcasedetect globstar histexpand histreedit histverify letoctal log login_shell multiline rc showme unset'.split(
    ' ',
  ),
]);
const MKSH_STARTUP_NAMES = new Set([
  ...KORN_STARTUP_NAMES,
  ...'asis inherit-xtrace login nohup physical sh stdin utf8-mode vi-esccomplete vi-tabcomplete'.split(
    ' ',
  ),
]);
const KSH_STARTUP_FLAGS = 'BCDEGHabefhiklmnprtuvx';
const MKSH_STARTUP_FLAGS = 'CUXabefhiklmnpruvx';
const KORN_OPTION_ALIASES = new Map([
  ['trackall', 'hashall'],
  ['clobber', 'noclobber'],
  ['exec', 'noexec'],
  ['glob', 'noglob'],
  ['log', 'nolog'],
  ['unset', 'nounset'],
]);

// Native Zsh 5.9 spellings (Src/options.c). The letters map through the same
// names as -o so that aliases and inversions have a single interpretation.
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
    t: 'singlecommand',
    u: 'nounset',
    v: 'verbose',
    w: 'chaselinks',
    x: 'xtrace',
  }),
);
const ZSH_OTHER_FLAGS = '01234689BDEGHJLMNOPQRSTUVWXYZdfghilry';
const ZSH_SH_STARTUP_FLAGS = new Map([
  ...Array.from(ZSH_STARTUP_FLAGS).filter(([flag]) => 'Caemnptuvx'.includes(flag)),
  ['b', 'notify'],
  ['f', 'noglob'],
]);
const ZSH_OPTION_ALIASES = new Map([
  ...KORN_OPTION_ALIASES,
  ['banghist', 'histexpand'],
  ['chaselinks', 'physical'],
  ['hashcmds', 'hashall'],
  ['histnofunctions', 'nolog'],
  ['ignorebraces', 'braceexpand'],
  ['interactivecomments', 'interactive-comments'],
  ['singlecommand', 'onecmd'],
  ['stdin', 'shinstdin'],
]);
const ZSH_INVERTED_OPTIONS = new Set(['clobber', 'exec', 'glob', 'ignorebraces', 'log', 'unset']);
const ZSH_STARTUP_NAMES = new Set(
  (
    'aliases aliasfuncdef allexport alwayslastprompt alwaystoend appendcreate appendhistory autocd ' +
    'autocontinue autolist automenu autonamedirs autoparamkeys autoparamslash autopushd autoremoveslash ' +
    'autoresume badpattern banghist bareglobqual bashautolist bashrematch beep bgnice braceccl bsdecho ' +
    'caseglob casematch casepaths cbases cprecedences cdablevars cdsilent chasedots chaselinks checkjobs ' +
    'checkrunningjobs clobber clobberempty combiningchars completealiases completeinword continueonerror ' +
    'correct correctall cshjunkiehistory cshjunkieloops cshjunkiequotes cshnullcmd cshnullglob debugbeforecmd ' +
    'emacs equals errexit errreturn exec extendedglob extendedhistory evallineno flowcontrol forcefloat ' +
    'functionargzero glob globalexport globalrcs globassign globcomplete globdots globstarshort globsubst ' +
    'hashcmds hashdirs hashexecutablesonly hashlistall histallowclobber histbeep histexpiredupsfirst ' +
    'histfcntllock histfindnodups histignorealldups histignoredups histignorespace histlexwords histnofunctions ' +
    'histnostore histsubstpattern histreduceblanks histsavebycopy histsavenodups histverify hup ignorebraces ' +
    'ignoreclosebraces ignoreeof incappendhistory incappendhistorytime interactive interactivecomments ' +
    'ksharrays kshautoload kshglob kshoptionprint kshtypeset kshzerosubscript listambiguous listbeep ' +
    'listpacked listrowsfirst listtypes localoptions localloops localpatterns localtraps login longlistjobs ' +
    'magicequalsubst mailwarning markdirs menucomplete monitor multibyte multifuncdef multios nomatch ' +
    'notify nullglob numericglobsort octalzeroes overstrike pathdirs pathscript pipefail posixaliases ' +
    'posixargzero posixbuiltins posixcd posixidentifiers posixjobs posixstrings posixtraps printeightbit ' +
    'printexitvalue privileged promptbang promptcr promptpercent promptsp promptsubst pushdignoredups ' +
    'pushdminus pushdsilent pushdtohome rcexpandparam rcquotes rcs recexact rematchpcre restricted rmstarsilent ' +
    'rmstarwait sharehistory shfileexpansion shglob shinstdin shnullcmd shoptionletters shortloops shortrepeat ' +
    'shwordsplit singlecommand singlelinezle sourcetrace sunkeyboardhack transientrprompt trapsasync ' +
    'typesetsilent typesettounset unset verbose vi warncreateglobal warnnestedvar xtrace zle braceexpand ' +
    'dotglob hashall histappend histexpand log mailwarn onecmd physical promptvars stdin trackall dvorak'
  ).split(' '),
);
const EDITING_MODES = new Set(['vi', 'emacs']);

function namedStartupOption(
  shell: StartupShell,
  name: string,
  enable: boolean,
): SetOptionChange | undefined {
  switch (shell) {
    case 'bash':
      return Object.hasOwn(SET_OPTION_FLAGS, name) ? { option: name, enable } : undefined;
    case 'dash':
      return DASH_STARTUP_OPTIONS.has(name) ? { option: name, enable } : undefined;
    case 'ksh': {
      // ksh93 accepts both names such as "noclobber" and inverted "no-clobber".
      const inverted = !KSH_STARTUP_NAMES.has(name) && name.startsWith('no');
      const base = inverted ? name.slice(2).replace(/^[-_]/u, '') : name;
      if (!KSH_STARTUP_NAMES.has(base)) return undefined;
      return {
        option: KORN_OPTION_ALIASES.get(base) ?? base,
        enable: enable !== (inverted !== (KORN_OPTION_ALIASES.has(base) && base !== 'trackall')),
      };
    }
    case 'mksh':
      return MKSH_STARTUP_NAMES.has(name)
        ? { option: KORN_OPTION_ALIASES.get(name) ?? name, enable }
        : undefined;
    case 'zsh': {
      const spelling = name.replaceAll('_', '').toLowerCase();
      const inverted = !ZSH_STARTUP_NAMES.has(spelling) && spelling.startsWith('no');
      const base = inverted ? spelling.slice(2) : spelling;
      if (!ZSH_STARTUP_NAMES.has(base)) return undefined;
      return {
        option: ZSH_OPTION_ALIASES.get(base) ?? base,
        enable: enable !== (inverted !== ZSH_INVERTED_OPTIONS.has(base)),
      };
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

function startupOptionChanges(
  args: readonly ShebangArgument[],
  shell: StartupShell,
): readonly SetOptionChange[] {
  const changes: SetOptionChange[] = [];
  const generic = shell === 'sh' || shell === 'posix';
  const korn = shell === 'ksh' || shell === 'mksh';
  const longOptionSigns = ATTACHED_STARTUP_NAMES[shell];
  let index = 0;
  let readsStdin = false;
  let dynamicRcfile = false;
  let interactive = false;
  let dashExtension = false;
  let zshShLetters = false;
  if (shell === 'bash') {
    // Bash consumes long options in an initial pass. Both -posix and --posix
    // work there, but a long option after a short flag cluster is invalid.
    for (let arg = args.at(index); typeof arg === 'string'; arg = args.at(index)) {
      if (!arg.startsWith('-')) break;
      const flag = arg.slice(arg.startsWith('--') ? 2 : 1);
      if (!BASH_LONG_FLAGS.has(flag)) break;
      index++;
      if (['help', 'version', 'dump-po-strings', 'dump-strings', 'pretty-print'].includes(flag)) {
        return [];
      }
      if (flag === 'init-file' || flag === 'rcfile') {
        const filename = args.at(index++);
        dynamicRcfile = filename === DYNAMIC_SHEBANG_ARGUMENT;
        if (typeof filename !== 'string' && !dynamicRcfile) return [];
      }
      if (flag === 'posix' || flag === 'verbose') changes.push({ option: flag, enable: true });
    }
  }

  while (index < args.length) {
    const arg = args[index++];
    if (typeof arg !== 'string') return [];
    if (shell === 'ksh' && (arg === '-' || arg === '+')) {
      changes.push({ option: 'xtrace', enable: false }, { option: 'verbose', enable: false });
      break;
    }
    if (arg === '-' || arg === '--') break;
    if ((shell === 'ksh' && arg === '++') || (shell === 'zsh' && arg === '+-')) break;
    if (arg === '+') {
      // Korn shells and Zsh stop here. Bash and dash continue reading flags.
      if (shell === 'mksh' || shell === 'zsh') break;
      if (shell === 'posix') return [];
      continue;
    }
    const sign = arg[0];
    if (sign !== '-' && sign !== '+') return [];
    const enable = sign === '-';
    const flags = arg.slice(1);
    let endOptions = false;
    for (let offset = 0; offset < flags.length; offset++) {
      const flag = flags[offset];
      let change: SetOptionChange | undefined;
      const long = offset === 0 && flag === '-' && longOptionSigns?.includes(sign) === true;
      if (flag === 'o' || (shell === 'bash' && flag === 'O') || long) {
        const inline = longOptionSigns === undefined ? '' : flags.slice(offset + 1);
        const name = long ? inline : inline || args.at(index++);
        if (typeof name !== 'string') return [];
        if (flag === 'O') {
          if (!BASH_SHOPT_NAMES.has(name)) return [];
          continue;
        }
        change = namedStartupOption(
          shell,
          long && shell === 'zsh' ? name.replaceAll('-', '_') : name,
          enable,
        );
        if (longOptionSigns !== undefined) offset = flags.length;
      } else if (flag === 'c') {
        return [];
      } else if (flag === 's') {
        if (generic) return [];
        readsStdin = shell === 'bash' || enable;
        continue;
      } else if (shell === 'bash' && flag === 'i') {
        interactive = enable;
        continue;
      } else if ((!generic && flag === 'l') || (shell === 'bash' && flag === 'r')) {
        continue;
      } else if (shell === 'zsh') {
        if (flag === '-' && offset === flags.length - 1) {
          endOptions = true;
          break;
        }
        // -b ends option parsing after this word. Known non-policy flags
        // leave earlier options intact while we keep checking input selection.
        if (flag === 'b' && !zshShLetters) {
          endOptions = true;
          continue;
        }
        if (' \t\v\f\r\n'.includes(flag) && /^[ \t\v\f\r\n]+$/u.test(flags.slice(offset))) break;
        const otherFlags = zshShLetters ? 'ilrTX' : ZSH_OTHER_FLAGS;
        if (otherFlags.includes(flag)) continue;
        const name = (zshShLetters ? ZSH_SH_STARTUP_FLAGS : ZSH_STARTUP_FLAGS).get(flag);
        if (name !== undefined) change = namedStartupOption(shell, name, enable);
      } else {
        if (shell === 'ksh') {
          if (flag === 'D') return [];
          // ksh93 uses -E for startup files.
          if (flag === 'E') continue;
          // ksh93 scans + clusters past hyphens. Only -- starts a named option.
          if (!enable && flag === '-') continue;
        }
        if (shell === 'sh' && (flag === 'I' || flag === 'V')) {
          // Keep the recognized prefix for dash-style sh invocations.
          dashExtension = true;
          continue;
        }
        if (generic && !POSIX_STARTUP_FLAGS.includes(flag)) return [];
        if (shell === 'ksh' && !KSH_STARTUP_FLAGS.includes(flag)) return [];
        if (shell === 'mksh' && !MKSH_STARTUP_FLAGS.includes(flag)) return [];
        const option =
          shell === 'dash' ? DASH_STARTUP_NAMES.get(flag) : OPTION_NAME_BY_FLAG.get(flag);
        if (option === undefined && korn) continue;
        if (option !== undefined) change = { option, enable };
      }
      if (change === undefined) return [];
      if (change.option === 'stdin' || change.option === 'shinstdin') {
        readsStdin = change.enable;
      } else if (change.option === 'shoptionletters') {
        zshShLetters = change.enable;
      } else if (
        Object.hasOwn(SET_OPTION_FLAGS, change.option) &&
        !EDITING_MODES.has(change.option) &&
        (!dashExtension || !change.enable)
      ) {
        changes.push(change);
        if (shell === 'ksh' && change.option === 'posix') {
          changes.push({ option: 'braceexpand', enable: !change.enable });
        }
      }
    }
    if (endOptions) break;
  }
  // The kernel appends this file's path after the explicit arguments.
  // An operand left after an option terminator selects a different script.
  return readsStdin || (interactive && dynamicRcfile) || index < args.length ? [] : changes;
}

/**
 * The option changes the shebang line passes to the shell (read by
 * the shared prologue definition and by
 * `compat/no-nounset-empty-array`). Read startup flags from the same argv
 * the interpreter checks use. Credit requires a supported startup option list
 * and selection of the script path appended by the kernel.
 *
 * @internal
 */
export function shebangOptionChanges(text: string): readonly SetOptionChange[] {
  if (!text.startsWith('#!')) return [];
  const invocation = readShebangInvocation(text.slice(2));
  if (
    invocation === undefined ||
    (invocation.shell !== 'ash' && !RECOGNIZED_SHELLS.has(invocation.shell))
  ) {
    return [];
  }
  const { shell, args } = invocation;
  if (shell === 'bats') return [];
  if (
    shell === 'bash' ||
    shell === 'dash' ||
    shell === 'sh' ||
    shell === 'ksh' ||
    shell === 'mksh' ||
    shell === 'zsh'
  ) {
    return startupOptionChanges(args, shell);
  }
  return startupOptionChanges(args, 'posix');
}
