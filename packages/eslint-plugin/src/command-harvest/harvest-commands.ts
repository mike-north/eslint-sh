/**
 * The command harvest: which external commands a shell file depends on.
 *
 * "Usage" here is the definition the declaration-convention rules compare
 * declarations against: every command name the file statically runs, minus
 * the shell's builtins and minus functions the file defines itself, following
 * transparent wrappers so that `sudo curl …` uses both `sudo` and `curl`.
 *
 * Every fact comes from `sh-analysis` through the `ShellSourceCode`
 * helpers. The inventory supplies represented commands in the file, wherever it
 * is nested (function bodies, `$(…)` in arguments, assignment values,
 * redirect targets, loop lists, case subjects, …), and each site's
 * `resolveInvokedCommand` supplies the wrapper chain. Whether a word is
 * static is the analysis answer (`WordResolution.static`), never decided
 * here.
 *
 * Out of scope, by design:
 *
 * - Dynamic command words (`"$cmd" x`, `sudo "$prog"`, `$(pick) x`). They
 *   name no knowable command; `no-dynamic-invocation` reports them. Static
 *   wrappers in front of a dynamic word (`sudo` in `sudo "$prog"`) are still
 *   used.
 * - Commands inside strings that another program runs (`bash -c '…'`,
 *   `env -S '…'`). Those are text, not syntax.
 *
 * This module owns ESLint dependency policy: builtin/function exclusion and
 * first-use report nodes. Opaque analysis boundaries travel with the harvest;
 * known observations do not prove exhaustive dependencies.
 */
import { resolveFunctionName } from '../language/word-resolution.js';
import { commandBasename } from '../language/command-resolution.js';
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-analysis';
import type { WrapperSpec } from 'sh-analysis';
import type { ShellCommandSite, ShellCommandUncertainty } from '../language/command-resolution.js';
import type { ShellSourceCode } from '../language/shell-source-code.js';
import { walkShell } from '../language/syntax-view.js';
import type { ShellNode, ShellNodeOf } from '../language/syntax-view.js';
import { builtinsForDialect } from './builtins/index.js';

/**
 * Options for {@link harvestCommands}.
 *
 * @internal
 */
export interface HarvestCommandsOptions {
  /**
   * The transparent-wrapper table to follow, forwarded to
   * `resolveInvokedCommand` unchanged. It **replaces** `sh-analysis`'s
   * `DEFAULT_TRANSPARENT_WRAPPERS` (spread the defaults in to extend them).
   * Defaults to `DEFAULT_TRANSPARENT_WRAPPERS`.
   */
  readonly transparentWrappers?: readonly WrapperSpec[];
  /** Whether an invocation of a name defined in the file can be excluded. */
  readonly excludeFunction?: (name: string, site: ShellCommandSite) => boolean;
}

/**
 * The first use of one external command in a file.
 *
 * @internal
 */
export interface HarvestedCommand {
  /** The command name, exactly as the shell would look it up (`jq`, `./build.sh`). */
  readonly name: string;
  /**
   * The `Word` node that names the command at its first use: the command
   * word itself, or for a wrapped command the word after the wrapper
   * (`curl` in `sudo curl x`). Falls back to the whole `CallExpr` in the
   * unexpected case that the word cannot be located.
   */
  readonly node: ShellNode;
  /** The command site of that first use. */
  readonly site: ShellCommandSite;
}

/**
 * Observed external dependencies and execution boundaries retained from analysis.
 * The map alone is deliberately insufficient to claim complete dependencies.
 * @internal
 */
export interface CommandHarvest {
  /** Known static external commands, keyed by name in first-use order. */
  readonly commands: ReadonlyMap<string, HarvestedCommand>;
  /** Opaque syntax whose dependencies remain unknown. */
  readonly uncertainties: readonly ShellCommandUncertainty[];
}

/** The names introduced by one declaration, including zsh's multi-name form. @internal */
export function functionNames(
  source: ShellSourceCode,
  node: ShellNodeOf<'FuncDecl'>,
): readonly string[] {
  const names = node.name === undefined ? node.names : [node.name];
  return names.flatMap((lit) => {
    const name = resolveFunctionName(source, lit);
    return name === null ? [] : [name];
  });
}

/**
 * The names of every function the file defines, anywhere in it (top level,
 * nested in another function, inside a conditional, …). Position is not read,
 * so this answers "could this name be a function", not "is it one at this
 * call": a call in a function body usually runs after a later definition, but a
 * top-level call before the definition does not run it. zsh's
 * `function a b { … }` defines every listed name.
 *
 * @internal
 */
export function definedFunctionNames(sourceCode: ShellSourceCode): ReadonlySet<string> {
  const names = new Set<string>();
  walkShell(sourceCode.ast, (node) => {
    if (node.type !== 'FuncDecl') return;
    for (const name of functionNames(sourceCode, node)) names.add(name);
  });
  return names;
}

/** A variable directory can still select a function with the complete path as its name. @internal */
export function mightNamePathFunction(
  names: ReadonlySet<string>,
  site: ShellCommandSite,
  index: number,
): boolean {
  const facts = site.argvFacts.at(index);
  if (facts === undefined || !facts.basename.known || facts.resolution.static) return false;
  const { knownPrefix, knownSuffix } = facts;
  for (const name of names) {
    if (
      name.length >= knownPrefix.length + knownSuffix.length &&
      name.startsWith(knownPrefix) &&
      name.endsWith(knownSuffix)
    )
      return true;
  }
  return false;
}

/**
 * The `Word` node in `site`'s command at argv position `index`. argv and the
 * `CallExpr`'s `args` list the same words in the same order, so a position
 * from `chainIndices` selects the syntax word directly.
 */
function wordNodeAt(site: ShellCommandSite, index: number): ShellNode {
  return site.node.args[index] ?? site.node;
}

/**
 * Returns known represented external commands `sourceCode` runs, keyed by name, each with
 * its first use. The map iterates in first-use (source) order.
 *
 * A command is every known name or basename in an invocation's wrapper chain (the
 * wrappers and the effective command), excluding:
 *
 * - words with neither known text nor a known basename;
 * - builtins of the file's dialect (`sourceCode.dialect`);
 * - functions the file defines anywhere, subject to `options.excludeFunction`.
 *
 * @throws `ShAnalyzeMaxDepthError` (`SH_ANALYSIS_MAX_DEPTH`, from `sh-analysis`) when the file's
 * nesting exceeds analysis's recursion guard: a partial harvest would miss
 * real commands.
 * @throws `ShAnalyzeInvalidWrapperSpecError` (`SH_ANALYSIS_INVALID_WRAPPER_SPEC`, from `sh-analysis`) when
 * `options.transparentWrappers` contains a malformed entry.
 * @internal
 */
export function harvestCommands(
  sourceCode: ShellSourceCode,
  options: HarvestCommandsOptions = {},
): CommandHarvest {
  const transparentWrappers = options.transparentWrappers ?? DEFAULT_TRANSPARENT_WRAPPERS;
  const builtins = builtinsForDialect(sourceCode.dialect);
  const functions = definedFunctionNames(sourceCode);
  const harvested = new Map<string, HarvestedCommand>();

  for (const site of sourceCode.getCommandInventory().commands) {
    const { chain, chainIndices } = site.resolveInvokedCommand({ transparentWrappers });
    for (const [position, word] of chain.entries()) {
      const name = word.static ? word.text : commandBasename(site, word, chainIndices[position]);
      if (name === null || harvested.has(name)) continue;
      if (word.static && builtins.has(name)) continue;
      if (
        position === 0 &&
        options.excludeFunction === undefined &&
        mightNamePathFunction(functions, site, chainIndices[position])
      )
        continue;
      if (word.static && functions.has(name) && (options.excludeFunction?.(name, site) ?? true)) {
        continue;
      }
      harvested.set(name, { name, node: wordNodeAt(site, chainIndices[position]), site });
    }
  }
  return { commands: harvested, uncertainties: sourceCode.getCommandInventory().uncertainties };
}
