/**
 * The command harvest: which commands a shell file runs.
 *
 * Every fact comes from `sh-ast/analyze`: `enumerateCommands` supplies every
 * command in the file wherever it is nested (function bodies, `$(…)` in
 * arguments, assignment values, redirect targets, loop lists, case subjects,
 * …), and `resolveArgv0` supplies each invocation's wrapper chain. Whether a
 * word is static is the analysis answer (`WordResolution.static`), never
 * decided here.
 *
 * This is the only harvest implementation in the repository. The plugin's
 * declaration-convention rules consume it through `harvestEnumeratedCommands`
 * (exported only from the `@eslint-sh/ast-services/internal` subpath) over the
 * same parse they lint, so CI inventories and lint findings cannot drift.
 */
import { LangBash, LangBats, LangMirBSDKorn, LangPOSIX, LangZsh, parseSync, walk } from 'sh-ast';
import type { CallExpr, File, ParseOptions, Word } from 'sh-ast';
import { enumerateCommands, resolveArgv0 } from 'sh-ast/analyze';
import type {
  Argv0UnresolvedReason,
  CommandSite,
  WordResolutionReason,
  WrapperSpec,
} from 'sh-ast/analyze';
import { builtinsForVariant } from './builtins/index.js';
import { defaultHarvestWrappers } from './wrappers.js';

/**
 * The `sh-ast` dialect constants a harvest supports: one definite dialect per
 * file, since builtins differ between them. `LangAuto` is not one: it names no
 * dialect until a file is parsed, and a parsed `File` does not record which
 * one it got.
 *
 * @public
 */
export type HarvestVariant =
  typeof LangBash | typeof LangPOSIX | typeof LangMirBSDKorn | typeof LangBats | typeof LangZsh;

/**
 * Options for {@link harvestFileCommands}: the dialect of the parsed file and
 * the wrapper table to follow.
 *
 * @public
 */
export interface HarvestFileOptions {
  /**
   * The `sh-ast` dialect constant (`LangBash`, `LangPOSIX`, `LangMirBSDKorn`,
   * `LangBats` or `LangZsh`), which selects the builtins that are not
   * reported and the default wrapper table. `LangBash` when omitted. Any
   * other value, `LangAuto` included, throws `RangeError` from every harvest
   * function before any parsing or analysis.
   */
  readonly Variant?: HarvestVariant;
  /**
   * The transparent-wrapper table to follow, in `sh-ast/analyze`'s
   * `WrapperSpec` shape. It **replaces** the default,
   * {@link defaultHarvestWrappers}`(Variant)`; spread that in to extend it.
   */
  readonly transparentWrappers?: readonly WrapperSpec[];
}

/**
 * Options for {@link harvestCommands}: {@link HarvestFileOptions} plus the
 * `Filename` that `sh-ast` puts in syntax-error messages.
 *
 * `Variant` also selects the parse dialect. The other parse options are not
 * exposed: `RecoverErrors` and `StopAt` would harvest a repaired or truncated
 * file, and comments never affect which commands run.
 *
 * @public
 */
export interface HarvestCommandsOptions extends HarvestFileOptions {
  /** Source name used in `sh-ast` syntax-error messages. */
  readonly Filename?: ParseOptions['Filename'];
}

/**
 * The fields every {@link CommandUsage} carries, static or dynamic.
 *
 * @public
 */
export interface CommandUsageBase {
  /**
   * The `sh-ast` `Word` at this usage's argv position: the command word
   * itself, or for a wrapped command the word after the wrapper (`curl` in
   * `sudo curl x`). For a dynamic usage it is the unresolvable word, or the
   * flag that stopped wrapper resolution. It is the parser's own record, so
   * `sh-ast`'s `nodePos`/`nodeEnd` give its UTF-8 byte position. Falls back to
   * the whole `CallExpr` in the unexpected case that the word cannot be
   * located.
   */
  readonly node: Word | CallExpr;
  /**
   * The `sh-ast/analyze` command site of the invocation this usage belongs
   * to: its `CallExpr`, its resolved argv, and the `context` path that
   * reaches it (function, `$(…)`, pipeline stage, …).
   */
  readonly site: CommandSite;
  /**
   * The wrapper word directly in front of this usage in its invocation
   * (`sudo` for `curl` in `sudo curl x`). Absent when this usage is the
   * invocation's first word. A builtin wrapper counts (`command` in
   * `command jq .`), even though the builtin itself is not reported.
   */
  readonly viaWrapper?: string;
  /**
   * The static words of the invocation's wrapper chain, outermost first, up
   * to and including this usage: `['sudo', 'env', 'curl']` for `curl` in
   * `sudo -u x env A=1 curl a`, `['sudo']` for `sudo` itself. A dynamic usage
   * has no name, so its chain ends with the wrapper in front of it (empty
   * when the command word itself is dynamic). Wrapper operands (`-u x`,
   * `A=1`) never appear.
   */
  readonly argv0Chain: readonly string[];
}

/**
 * A usage whose command name is known statically.
 *
 * @public
 */
export interface StaticCommandUsage extends CommandUsageBase {
  /** Discriminant: the name is known. */
  readonly dynamic: false;
  /** The command name exactly as the shell would look it up (`jq`, `./build.sh`). */
  readonly name: string;
}

/**
 * A place where the file runs a command that cannot be named statically:
 * `"$cmd" x`, the `"$prog"` in `sudo "$prog"`, `$(pick) x`, or a wrapper flag
 * that resolution does not guess past (`sudo -D /tmp rm`, `env -S '…'`).
 *
 * @public
 */
export interface DynamicCommandUsage extends CommandUsageBase {
  /** Discriminant: the command is unknowable before run time. */
  readonly dynamic: true;
  /** Always `null`: a dynamic word names no knowable command. */
  readonly name: null;
  /**
   * Why the command is unknowable, as `sh-ast/analyze` reports it: a
   * `WordResolutionReason` (`expansion`, `glob`, …) for the word itself, or an
   * `Argv0UnresolvedReason` (`unknown-flag`, `embedded-command`, …) for a
   * wrapper that resolution stopped at.
   */
  readonly reason: WordResolutionReason | Argv0UnresolvedReason;
}

/**
 * One use of a command in a shell file: either a {@link StaticCommandUsage}
 * or a {@link DynamicCommandUsage}, told apart by `dynamic`.
 *
 * @public
 */
export type CommandUsage = StaticCommandUsage | DynamicCommandUsage;

/**
 * The `Variant` a harvest runs under: `LangBash` only when the option is
 * absent. `null` is not "absent"; it reaches {@link builtinsForVariant} and is
 * rejected there, as the README promises.
 */
function variantOf(options: HarvestFileOptions): unknown {
  // Read as `unknown`: a JavaScript caller may pass `null`, which `??` would turn into the default.
  const variant: unknown = options.Variant;
  return variant === undefined ? LangBash : variant;
}

/**
 * The names of every function the file defines, anywhere in it (top level,
 * nested in another function, inside a conditional, in `$(…)`, …). Position
 * does not matter: a call that precedes the definition, or that is only
 * reached through it, still runs the function and not an external command.
 * zsh's `function a b { … }` defines every listed name.
 */
function definedFunctionNames(file: File): ReadonlySet<string> {
  const names = new Set<string>();
  walk(file, (node) => {
    if (node?.Type === 'FuncDecl') {
      for (const lit of [node.Name, ...(node.Names ?? [])]) {
        if (typeof lit?.Value === 'string') names.add(lit.Value);
      }
    }
    return true;
  });
  return names;
}

/**
 * The `Word` in `site`'s command at argv position `index`. Sites from
 * `enumerateCommands` align argv with `CallExpr.Args`, so a position from
 * `chainIndices` selects the syntax word directly.
 */
function wordAt(site: CommandSite, index: number): Word | CallExpr {
  return site.node.Args?.[index] ?? site.node;
}

/**
 * Returns every command use in an already-parsed `sh-ast` file, in tree
 * order: invocations as `enumerateCommands` lists them (source order, with an
 * invocation before the commands nested in its own words, so `$(pick) x`
 * yields the outer word, then `pick`), and within one invocation its wrapper
 * chain outermost first. A command used three times appears three times.
 *
 * For each invocation, every word of its wrapper chain is a usage (the
 * wrappers and the effective command), except:
 *
 * - builtins of the `Variant` dialect (`cd`, `echo`, `local` under bash; bats
 *   helpers such as `run` under `LangBats`);
 * - functions the file defines anywhere.
 *
 * A word that cannot be named statically is a {@link DynamicCommandUsage}; it
 * ends its chain, since resolution never guesses through it. A static wrapper
 * in front of it is still a {@link StaticCommandUsage}.
 *
 * Commands inside strings that another program runs (`bash -c '…'`) are text,
 * not syntax, and are not harvested.
 *
 * @param file - A `File` from `sh-ast`'s `parseSync` (or `parseWithPositionsSync`).
 * @param options - The file's dialect and the wrapper table.
 * @throws RangeError when `options.Variant` is not a {@link HarvestVariant},
 * before any analysis.
 * @throws `ShAnalyzeMaxDepthError` (from `sh-ast`) when the file's nesting
 * exceeds analysis's recursion guard: a partial harvest would miss real
 * commands.
 * @throws `ShAnalyzeInvalidWrapperSpecError` (from `sh-ast`) when
 * `options.transparentWrappers` contains a malformed entry.
 *
 * @public
 */
export function harvestFileCommands(file: File, options: HarvestFileOptions = {}): CommandUsage[] {
  builtinsForVariant(variantOf(options));
  return harvestEnumeratedCommands(file, enumerateCommands(file), options);
}

/**
 * {@link harvestFileCommands} over command sites the caller has already
 * enumerated, so a caller that needs the sites anyway pays for one
 * `enumerateCommands` pass instead of two. The ESLint plugin is that caller:
 * it builds one site index per linted file and shares it between every rule
 * and the harvest.
 *
 * Nothing is cached here. `sites` must be `enumerateCommands(file)` for the
 * current state of `file`; the result describes those sites, so sites from
 * before an edit describe the tree before the edit. The public functions
 * always enumerate afresh, which is why they cannot return stale results.
 *
 * @param file - The parsed file, walked for the functions it defines.
 * @param sites - `enumerateCommands(file)`, in its order.
 * @param options - As for {@link harvestFileCommands}.
 * @internal
 */
export function harvestEnumeratedCommands(
  file: File,
  sites: readonly CommandSite[],
  options: HarvestFileOptions = {},
): CommandUsage[] {
  const builtins = builtinsForVariant(variantOf(options));
  // Validated just above, so the narrowing is safe.
  const variant = variantOf(options) as HarvestVariant;
  const transparentWrappers = options.transparentWrappers ?? defaultHarvestWrappers(variant);
  const functions = definedFunctionNames(file);
  const usages: CommandUsage[] = [];

  for (const site of sites) {
    const { chain, chainIndices } = resolveArgv0(site, { transparentWrappers });
    const argv0Chain: string[] = [];
    for (const [position, word] of chain.entries()) {
      const shared = {
        node: wordAt(site, chainIndices[position] ?? 0),
        site,
        ...(argv0Chain.length === 0 ? {} : { viaWrapper: argv0Chain[argv0Chain.length - 1] }),
      };
      if (!word.static) {
        const reason = word.reason;
        usages.push({ dynamic: true, name: null, reason, ...shared, argv0Chain: [...argv0Chain] });
        continue;
      }
      argv0Chain.push(word.text);
      if (builtins.has(word.text) || functions.has(word.text)) continue;
      usages.push({ dynamic: false, name: word.text, ...shared, argv0Chain: [...argv0Chain] });
    }
  }
  return usages;
}

/**
 * Parses shell source and returns every command use in it; see
 * {@link harvestFileCommands} for exactly what is and is not a usage. Needs
 * no ESLint: the only runtime dependency is `sh-ast`.
 *
 * @example
 * ```js
 * harvestCommands('sudo -u x curl -s "$url" | jq .\n"$tool" x\n');
 * // [
 * //   { dynamic: false, name: 'sudo', argv0Chain: ['sudo'], … },
 * //   { dynamic: false, name: 'curl', viaWrapper: 'sudo', argv0Chain: ['sudo', 'curl'], … },
 * //   { dynamic: false, name: 'jq', argv0Chain: ['jq'], … },
 * //   { dynamic: true, name: null, reason: 'expansion', argv0Chain: [], … },
 * // ]
 * ```
 *
 * @param text - Shell source.
 * @param options - The dialect (`Variant`, bash when omitted), the wrapper
 * table, and the `Filename` for syntax-error messages.
 * @throws RangeError when `options.Variant` is not a {@link HarvestVariant},
 * before `text` is parsed, exactly as {@link harvestFileCommands} does.
 * @throws `ParseError` or `LangError` (from `sh-ast`) when `text` is not valid
 * in the selected dialect: a harvest of a file that does not parse would be
 * guesswork. Other `sh-ast` failures and the errors
 * {@link harvestFileCommands} documents are thrown as they are.
 *
 * @public
 */
export function harvestCommands(
  text: string,
  options: HarvestCommandsOptions = {},
): CommandUsage[] {
  const { Filename, ...harvestOptions } = options;
  // Rejects an unsupported Variant before the parser can, so both entry points fail alike.
  builtinsForVariant(variantOf(options));
  const file = parseSync(text, {
    ...(options.Variant === undefined ? {} : { Variant: options.Variant }),
    ...(Filename === undefined ? {} : { Filename }),
  });
  return harvestFileCommands(file, harvestOptions);
}
