/**
 * Bridges command-level questions from ESLint view identity back to faithful
 * syntax. `sh-ast/analyze` owns what a command invocation is and which command
 * it runs; this module only builds the per-file index of the `CommandSite`s
 * analysis reports, maps a lint `CallExpr` to its raw syntax node, and maps
 * each site's raw `CallExpr` forward to its lint view node, so every rule gets
 * the analysis answer rather than a local reinterpretation.
 */
import { enumerateCommands, resolveArgv0 } from 'sh-ast/analyze';
import type {
  Argv0Resolution,
  CallExpr,
  CommandContext,
  CommandSite,
  ResolveArgv0Options,
  WordResolution,
} from 'sh-ast/analyze';
import { syntaxForNode, viewForSyntax, withoutCrlfCarriageReturn } from './syntax-view.js';
import type { ShellFile, ShellNode } from './syntax-view.js';

/**
 * Every command site in one parsed file, from a single `enumerateCommands`
 * call. `sites` keeps analysis's own list and order (source order); `byNode`
 * looks a site up by the raw `CallExpr` object analysis reports as
 * `CommandSite.node`. A `CallExpr` with no entry invokes no command (an
 * assignment-only statement such as `FOO=1`).
 * @internal
 */
export interface CommandSiteIndex {
  readonly sites: readonly CommandSite[];
  readonly byNode: ReadonlyMap<CallExpr, CommandSite>;
}

/**
 * One command invocation in a linted shell file, in lint-view terms: an
 * `sh-ast/analyze` `CommandSite` whose `node` is the `CallExpr` view node
 * ESLint passes to rule visitors, so a rule can `context.report()` on it.
 *
 * The data comes from `sh-ast/analyze`'s `enumerateCommands` and is facts
 * only: how the command is reached and what its words resolve to, never a
 * verdict on whether running it is safe. A dynamic (`static: false`) `argv0`
 * is a normal result.
 *
 * Read one through `ShellSourceCode.getCommandSites()`.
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
  readonly node: ShellNode;
  /**
   * The path from the file root to this command, outermost frame first,
   * exactly as `sh-ast/analyze` reports it. For example, `date` in
   * `f() { echo "$(date)"; }` has
   * `[{ kind: 'function', name: 'f' }, { kind: 'cmdSubst' }]`.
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
  /**
   * Follows this command's argv0 through transparent wrappers (`env`, `sudo`,
   * `nohup`, `exec`, …) and returns `sh-ast/analyze`'s `resolveArgv0`
   * result. Same answer as
   * `ShellSourceCode.resolveInvokedCommand(node, options)`; both read the
   * same per-file index.
   *
   * @param options - Forwarded to `resolveArgv0` unchanged.
   * `transparentWrappers` replaces `sh-ast/analyze`'s
   * `DEFAULT_TRANSPARENT_WRAPPERS`; spread the defaults into the array to
   * extend them instead.
   * @returns A new result on every call. Its `chain` and `chainIndices`
   * arrays belong to the caller. `chainIndices` gives each chain entry's
   * position in this site's `argv`.
   * @throws `ShAnalyzeInvalidWrapperSpecError` (from `sh-ast/analyze`) when
   * `options.transparentWrappers` contains a malformed entry.
   */
  resolveInvokedCommand(options?: ResolveArgv0Options): Argv0Resolution;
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
 * rules: `getCommandSites` exposes each site's `context`, `argv0` and `argv`.
 * Analysis also shares one `context` array and its frames between
 * sibling commands. So every site is frozen in place here, before any rule
 * can see it (see {@link freezeCommandSite}).
 *
 * @throws TypeError when `file` has no associated parsed syntax.
 * @throws `ShAnalyzeMaxDepthError` (from `sh-ast/analyze`) when the file's
 * nesting exceeds analysis's recursion guard. It propagates unchanged: a
 * partial index would silently omit real commands, so callers fail closed.
 */
function buildCommandSiteIndex(file: ShellFile): CommandSiteIndex {
  const syntax = syntaxForNode(file);
  if (syntax?.Type !== 'File') {
    throw new TypeError('expected a parsed shell File from this language adapter');
  }
  const sites = Object.freeze(
    enumerateCommands(syntax).map((site) => freezeCommandSite(withLfArgv(site))),
  );
  return { sites, byNode: new Map(sites.map((site) => [site.node, site])) };
}

/** The one site index per projected file, so every consumer shares one enumeration. */
const commandSiteIndexes = new WeakMap<ShellFile, CommandSiteIndex>();

/**
 * Returns `file`'s {@link CommandSiteIndex}, building it with
 * {@link buildCommandSiteIndex} on first use and reusing it afterwards.
 * `ShellSourceCode`'s command helpers and the command harvest both read it,
 * so a lint run calls `enumerateCommands` once per file however many rules ask.
 *
 * It is keyed by the lint view's `File` object, which is projected once per
 * parse and never re-projected, and the index describes the parser's syntax
 * as it was when first asked. That is the same lifetime the index had as a
 * `ShellSourceCode` field: one parse, one index. A new parse yields a new view
 * `File` and so a new index; nothing keyed by an older view can be returned
 * for it.
 *
 * @throws As {@link buildCommandSiteIndex}; a failed build is not cached.
 * @internal
 */
export function commandSiteIndexFor(file: ShellFile): CommandSiteIndex {
  let index = commandSiteIndexes.get(file);
  if (index === undefined) {
    index = buildCommandSiteIndex(file);
    commandSiteIndexes.set(file, index);
  }
  return index;
}

/**
 * `site` with each argv word resolved as its LF equivalent (see
 * `withoutCrlfCarriageReturn`): on CRLF input, a static word that ends its
 * line otherwise carries the terminator's `\r` (`ls\r`). Normalizing argv
 * here, once, reaches every consumer, because `resolveArgv0` reads wrapper
 * chains from `site.argv` and `getCommandName` reads `site.argv0`.
 */
function withLfArgv(site: CommandSite): CommandSite {
  const words = site.node.Args ?? [];
  const argv = site.argv.map((resolution, index) =>
    withoutCrlfCarriageReturn(words[index] ?? null, resolution),
  );
  if (argv.every((resolution, index) => resolution === site.argv[index])) return site;
  return { ...site, argv0: argv[0], argv };
}

/**
 * Freezes the data a rule can reach through `site`: the site, its `context`
 * array and each frame, its `argv` array and each resolution (`argv0` is
 * `argv[0]`, frozen again harmlessly). `site.node` is the parser's syntax
 * record, which rules never receive, and is left alone.
 *
 * Freezing in place, instead of copying, keeps every value identical to what
 * analysis returned. That is safe because `enumerateCommands` builds these
 * objects fresh on each call, and nothing in `sh-ast/analyze` writes to them
 * after it returns: `resolveArgv0` only reads a site. A frame's fields are
 * primitives or source text, so freezing each frame shallowly is complete.
 */
function freezeCommandSite(site: CommandSite): CommandSite {
  for (const frame of site.context) Object.freeze(frame);
  Object.freeze(site.context);
  for (const word of site.argv) Object.freeze(word);
  Object.freeze(site.argv);
  Object.freeze(site.argv0);
  return Object.freeze(site);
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
 * @throws Error when a site's `CallExpr` has no view node in `file`. Analysis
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
      if (node === undefined) {
        throw new Error('command site has no CallExpr in the lint view of this file');
      }
      return Object.freeze({
        node,
        context: site.context,
        argv0: site.argv0,
        argv: site.argv,
        resolveInvokedCommand: (options?: ResolveArgv0Options) => resolveArgv0(site, options),
      });
    }),
  );
}

/**
 * Returns the parser's own `CallExpr` behind a lint `CallExpr`.
 *
 * @throws TypeError when `callExpr` is not a parsed `CallExpr` from this
 * language adapter (a fabricated or synthetic view node has no syntax).
 * @internal
 */
export function rawCallExprFor(callExpr: ShellNode): CallExpr {
  const syntax = syntaxForNode(callExpr);
  if (syntax?.Type !== 'CallExpr') {
    throw new TypeError('expected a parsed shell CallExpr from this language adapter');
  }
  return syntax;
}
