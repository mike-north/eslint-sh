/**
 * Maps reusable command observations onto ESLint source identity. sh-analysis owns
 * represented command sites, their context and opaque execution boundaries; this
 * adapter indexes the original syntax nodes and maps every observation to its
 * original lint view without interpreting source text or choosing lint policy.
 *
 * Missing source associations are invariant failures. Commands and uncertainties
 * must never disappear during projection; analysis resource/configuration errors
 * propagate unchanged instead of becoming partial inventories or parser errors.
 */
import { enumerateCommands, resolveArgv0 } from 'sh-analysis';
import type {
  Argv0ChainWord,
  Argv0Resolution,
  CommandUncertainty,
  CommandContext,
  CommandSite,
  ResolveArgv0Options,
  WordFacts,
  WordResolution,
} from 'sh-analysis';
import type { CallExpr } from 'sh-ast';
import { syntaxForNode, viewForSyntax } from './syntax-view.js';
import { analysisDialect, withLfWordFacts } from './word-resolution.js';
import type { ShellDialect } from './shell-language-options.js';
import type { ShellFile, ShellNode, ShellNodeOf } from './syntax-view.js';

/** Inventory requested with the source dialect always includes facts. @internal */
export type DialectCommandSite = CommandSite & Required<Pick<CommandSite, 'dialect' | 'argvFacts'>>;

/**
 * Every command site in one parsed file, from a single `enumerateCommands`
 * call. `sites` keeps analysis's own list and order (source order); `byNode`
 * looks a site up by the raw `CallExpr` object analysis reports as
 * `CommandSite.node`. A `CallExpr` with no entry invokes no command (an
 * assignment-only statement such as `FOO=1`).
 * @internal
 */
export interface CommandSiteIndex {
  readonly sites: readonly DialectCommandSite[];
  /** Opaque execution boundaries retained alongside represented commands. */
  readonly uncertainties: readonly CommandUncertainty[];
  readonly byNode: ReadonlyMap<CallExpr, DialectCommandSite>;
}

/**
 * One command invocation in a linted shell file, in lint-view terms: an
 * `sh-analysis` `CommandSite` whose `node` is the `CallExpr` view node
 * ESLint passes to rule visitors, so a rule can `context.report()` on it.
 *
 * The data comes from `sh-analysis`'s `enumerateCommands` and is facts
 * only: how the command is reached and what its words resolve to, never a
 * verdict on whether running it is safe. A dynamic (`static: false`) `argv0`
 * is a normal result.
 *
 * Read one through `ShellSourceCode.getCommandInventory().commands`.
 *
 * Every rule linting a file sees the same sites, so each one is deeply
 * frozen: the entry, its `context` array and every frame in it, its `argv`
 * array, and every `WordResolution` in `argv` (`argv0` included). Writing to
 * any of them throws in strict-mode code and is ignored otherwise, so one rule
 * cannot change what another rule reads. The `node` is the shared lint view
 * node, which, like every node ESLint passes to rules, is not frozen and must
 * not be modified.
 *
 * @public
 */
export interface ShellCommandSite {
  /**
   * The `CallExpr` view node for this command: the same object (`===`)
   * ESLint passes to a `CallExpr` visitor, with `range` and `loc` in this
   * file's UTF-16 coordinates.
   */
  readonly node: ShellNodeOf<'CallExpr'>;
  /**
   * The path from the file root to this command, outermost frame first,
   * exactly as `sh-analysis` reports it. For example, `date` in
   * `f() { echo "$(date)"; }` has
   * `[{ kind: 'function', names: ['f'] }, { kind: 'cmdSubst' }]`.
   * Function frames list names in declaration order. Anonymous functions have an empty list.
   */
  readonly context: readonly CommandContext[];
  /** The command word (`argv[0]`) resolved with `{ context: 'command-argument' }`. */
  readonly argv0: WordResolution;
  /**
   * Every word of the command, `argv0` included, in argument order, each
   * resolved with `{ context: 'command-argument' }`. Leading `VAR=val`
   * assignments are not part of argv.
   */
  readonly argv: readonly WordResolution[];
  /** Word facts for the same original argv positions, using the parsed dialect. */
  readonly argvFacts: readonly WordFacts[];
  /**
   * Follows this command's argv0 through transparent wrappers (`env`, `sudo`,
   * `nohup`, `exec`, …) and returns `sh-analysis`'s `resolveArgv0`
   * result. Same answer as
   * `ShellSourceCode.resolveInvokedCommand(node, options)`; both read the
   * same per-file index.
   *
   * The final `chainIndices` entry indexes the word associated with
   * `effective` in `node.args`. If `effective` is the same object as that
   * position's `argvFacts[index].resolution`, it describes the word itself.
   * A non-static word reached through a wrapper may still be an operand
   * whose role is unresolved. The `basename` fact can be known even when
   * the directory is dynamic. If the basename fact is unknown and `effective`
   * is static, its `text` supplies the whole path.
   *
   * @param options - Wrapper and interpreter settings. Resolution uses the parsed dialect.
   * `transparentWrappers` replaces `sh-analysis`'s
   * `DEFAULT_TRANSPARENT_WRAPPERS`; spread the defaults into the array to
   * extend them instead.
   * @returns A new result on every call. Its `chain` and `chainIndices`
   * arrays belong to the caller. `chainIndices` gives each chain entry's
   * position in this site's `argv`.
   * @throws `ShAnalyzeInvalidWrapperSpecError` (`SH_ANALYSIS_INVALID_WRAPPER_SPEC`, from `sh-analysis`) when
   * `options.transparentWrappers` contains a malformed entry.
   */
  resolveInvokedCommand(options?: ResolveArgv0Options): Argv0Resolution;
}

/** The known basename of a real chain word at its original argv position. @internal */
export function commandBasename(
  site: ShellCommandSite,
  word: Argv0ChainWord,
  index: number,
): string | null {
  const facts = site.argvFacts.at(index);
  // An unresolved wrapper flag or embedded program is not an observed command word.
  if (word !== facts?.resolution || !facts.basename.known) return null;
  return facts.basename.text;
}

/**
 * An opaque executable construct projected onto the original ESLint view.
 * Its presence limits inventory completeness; it does not assert a hidden command.
 * @public
 */
export interface ShellCommandUncertainty {
  /** The analysis observation, without a lint-policy interpretation. */
  readonly reason: CommandUncertainty['reason'];
  /** Original projected construct, with this file's UTF-16 range and location. */
  readonly node: ShellNode;
  /** Context reaching the opaque construct, outermost frame first. */
  readonly context: readonly CommandContext[];
}

/**
 * Represented commands and opaque execution boundaries in one linted file.
 * Consumers requiring complete execution knowledge must consider uncertainties.
 * @public
 */
export interface ShellCommandInventory {
  /** Known represented command sites, in source order. */
  readonly commands: readonly ShellCommandSite[];
  /** Opaque constructs whose executable contents cannot be enumerated. */
  readonly uncertainties: readonly ShellCommandUncertainty[];
}

/**
 * Builds the {@link CommandSiteIndex} for a whole parsed file with a single
 * `enumerateCommands` call over the file's original syntax. Each site's
 * `node` is the parser's own `CallExpr` object, the same object the lint view
 * associates with its projected `CallExpr`, so lookups are by identity.
 *
 * Building a `CommandSite` by hand instead would duplicate analysis's choices
 * about which words form argv and how they resolve, which is exactly the drift
 * this bridge exists to prevent.
 *
 * The index is shared by every rule linting the file, and its data reaches
 * rules: `getCommandInventory` exposes each site's `context`, `argv0` and `argv`.
 * Analysis also shares one `context` array and its frames between
 * sibling commands. So every site is frozen in place here, before any rule
 * can see it (see {@link freezeCommandSite}).
 *
 * @throws TypeError with `ESLINT_SH_FILE_NODE` when `file` has no associated parsed syntax.
 * @throws `ShAnalyzeMaxDepthError` (`SH_ANALYSIS_MAX_DEPTH`, from `sh-analysis`) when the file's
 * nesting exceeds analysis's recursion guard. It propagates unchanged: a
 * partial index would silently omit real commands, so callers fail closed.
 * @internal
 */
export function buildCommandSiteIndex(file: ShellFile, dialect: ShellDialect): CommandSiteIndex {
  const syntax = syntaxForNode(file);
  if (syntax?.Type !== 'File') {
    throw Object.assign(new TypeError('expected a parsed shell File from this language adapter'), {
      code: 'ESLINT_SH_FILE_NODE',
    });
  }
  const inventory = enumerateCommands(syntax, { dialect: analysisDialect(dialect) });
  const sites = Object.freeze(
    inventory.commands.map((site) => freezeCommandSite(withLfArgv(site))),
  );
  const uncertainties = Object.freeze(
    inventory.uncertainties.map((uncertainty) => {
      freezeCommandContext(uncertainty.context);
      return Object.freeze(uncertainty);
    }),
  );
  return { sites, uncertainties, byNode: new Map(sites.map((site) => [site.node, site])) };
}

/**
 * `site` with each argv word resolved as its LF equivalent (see
 * `withoutCrlfCarriageReturn`): on CRLF input, a static word that ends its
 * line otherwise carries the terminator's `\r` (`ls\r`). Normalizing argv
 * here, once, reaches every consumer, because `resolveArgv0` reads wrapper
 * chains from `site.argv` and `getCommandName` reads `site.argv0`.
 */
function withLfArgv(site: CommandSite): DialectCommandSite {
  const { dialect, argvFacts: observed } = site;
  if (dialect === undefined || observed === undefined) {
    throw new Error('dialect-aware command inventory must include word facts');
  }
  const words = site.node.Args ?? [];
  const argvFacts = observed.map((facts, index) => withLfWordFacts(words[index] ?? null, facts));
  const argv = argvFacts.map(({ resolution }) => resolution);
  return { ...site, dialect, argvFacts, argv0: argv[0], argv };
}

/** Resolves wrappers using the same dialect and facts as command enumeration. @internal */
export function resolveSiteArgv0(
  site: DialectCommandSite,
  options?: ResolveArgv0Options,
): Argv0Resolution {
  return resolveArgv0(site, { ...options, dialect: site.dialect });
}

/**
 * Freezes the data a rule can reach through `site`: the site, its `context`
 * array and each frame, its `argv` array and each resolution (`argv0` is
 * `argv[0]`, frozen again harmlessly). `site.node` is the parser's syntax
 * record, which rules never receive, and is left alone.
 *
 * Freezing in place, instead of copying, keeps every value identical to what
 * analysis returned. That is safe because `enumerateCommands` builds these
 * objects fresh on each call, and nothing in `sh-analysis` writes to them
 * after it returns: `resolveArgv0` only reads a site.
 */
function freezeCommandSite(site: DialectCommandSite): DialectCommandSite {
  freezeCommandContext(site.context);
  for (const word of site.argv) Object.freeze(word);
  for (const facts of site.argvFacts) {
    Object.freeze(facts.features);
    Object.freeze(facts.fields);
    Object.freeze(facts.basename);
    Object.freeze(facts);
  }
  Object.freeze(site.argvFacts);
  Object.freeze(site.argv);
  Object.freeze(site.argv0);
  return Object.freeze(site);
}

/** Freezes the shared context frames and their function name lists. */
function freezeCommandContext(context: readonly CommandContext[]): void {
  for (const frame of context) {
    if (frame.kind === 'function') Object.freeze(frame.names);
    Object.freeze(frame);
  }
  Object.freeze(context);
}

/**
 * Re-expresses every site in `index` in lint-view terms, in analysis's order.
 * Each `node` comes from the syntax → view association recorded when `file`
 * was projected, so no second walk of the view is needed and the node is the
 * very object ESLint's traversal visits. The returned array and its entries
 * are frozen, and the `context`, `argv0` and `argv` they carry were frozen
 * when the index was built: the same array is shared by every rule linting
 * this file.
 *
 * @throws Error with `ESLINT_SH_COMMAND_SITE_VIEW` when a site's `CallExpr` has no view node in `file`. Analysis
 * of the same parse only reports parser nodes the projection saw, so this
 * marks a broken invariant rather than a shell construct; failing loudly is
 * safer than silently dropping a command.
 * @internal
 */
export function viewCommandSites(
  file: ShellFile,
  index: CommandSiteIndex,
): readonly ShellCommandSite[] {
  return Object.freeze(
    index.sites.map((site): ShellCommandSite => {
      const node = viewForSyntax(file, site.node);
      if (node?.type !== 'CallExpr') {
        throw Object.assign(
          new Error('command site has no CallExpr in the lint view of this file'),
          { code: 'ESLINT_SH_COMMAND_SITE_VIEW' },
        );
      }
      return Object.freeze({
        node,
        context: site.context,
        argv0: site.argv0,
        argv: site.argv,
        argvFacts: site.argvFacts,
        resolveInvokedCommand: (options?: ResolveArgv0Options) => resolveSiteArgv0(site, options),
      });
    }),
  );
}

/**
 * Projects inventory limits by original syntax identity, using the same associations
 * as command sites. A missing association is an adapter invariant failure, never
 * permission to silently discard uncertainty or reinterpret shell source text.
 * @internal
 */
export function viewCommandInventory(
  file: ShellFile,
  index: CommandSiteIndex,
): ShellCommandInventory {
  const uncertainties = Object.freeze(
    index.uncertainties.map((uncertainty): ShellCommandUncertainty => {
      const node = viewForSyntax(file, uncertainty.node);
      if (node === undefined) {
        throw Object.assign(
          new Error('command uncertainty has no node in the lint view of this file'),
          {
            code: 'ESLINT_SH_COMMAND_UNCERTAINTY_VIEW',
          },
        );
      }
      return Object.freeze({ reason: uncertainty.reason, node, context: uncertainty.context });
    }),
  );
  return Object.freeze({ commands: viewCommandSites(file, index), uncertainties });
}

/**
 * Returns the parser's own `CallExpr` behind a lint `CallExpr`.
 *
 * @throws TypeError with `ESLINT_SH_CALL_NODE` when `callExpr` is not a parsed `CallExpr` from this
 * language adapter (a fabricated or synthetic view node has no syntax).
 * @internal
 */
export function rawCallExprFor(callExpr: ShellNode): CallExpr {
  const syntax = syntaxForNode(callExpr);
  if (syntax?.Type !== 'CallExpr') {
    throw Object.assign(
      new TypeError('expected a parsed shell CallExpr from this language adapter'),
      { code: 'ESLINT_SH_CALL_NODE' },
    );
  }
  return syntax;
}
