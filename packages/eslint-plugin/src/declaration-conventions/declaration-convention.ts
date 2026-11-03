/**
 * The declaration-convention extension point: how a project states which
 * external commands a script depends on.
 *
 * Which commands a script *uses* is a fact this plugin can derive from the
 * syntax tree. How a script *declares* the commands it intends to use is
 * project policy — a header comment, a manifest variable, a sourced
 * dependency file — and differs between consumers. This plugin therefore
 * never hardcodes a declaration syntax. Rules that compare usage against
 * declarations ask a {@link DeclarationConvention} for the declarations and,
 * when they offer an autofix, ask the same convention to produce the edit,
 * because only the convention knows its own syntax.
 *
 * A convention is bound by the consumer, through the shared
 * `settings.sh.declarationConvention` setting (see
 * `../rules/resolve-declaration-convention.ts`). This package ships exactly one
 * reference implementation, `commentPragma` (`./comment-pragma.ts`).
 */
import type { RuleTextEdit, RuleTextEditor } from '@eslint/core';
import type { ShellSourceCode } from '../language/shell-source-code.js';

/**
 * One command a script declares it depends on, as reported by a
 * {@link DeclarationConvention}.
 *
 * @public
 */
export interface DeclaredCommand {
  /** The declared command name, exactly as it would be invoked (`jq`, `docker-compose`). */
  readonly name: string;
  /**
   * The `[start, end)` source range of this declaration, as UTF-16 offsets
   * into `sourceCode.text` (the same coordinates as every node's `range`).
   * Rules report a declaration at this range, so it should cover the text
   * that declares this one name and nothing else.
   */
  readonly range: readonly [number, number];
}

/**
 * How a project declares the external commands its shell scripts depend on.
 *
 * Implement this to teach the plugin a project's own declaration syntax, then
 * bind it with `settings: { sh: { declarationConvention: myConvention } }`.
 * Until a convention is bound, rules that consume one report nothing.
 *
 * Bind it through `settings`, not through a rule's options: ESLint copies
 * rule options with `structuredClone`, which cannot copy functions. Define it
 * as a plain object whose methods are its own properties, and bind it in one
 * config entry: when two matching config entries both set it, ESLint merges
 * the two objects property by property, which drops methods inherited from a
 * class prototype and can mix methods from two different conventions.
 *
 * {@link commentPragma} is the reference implementation.
 *
 * @public
 */
export interface DeclarationConvention {
  /**
   * Returns every command `sourceCode` declares, in source order. A name
   * declared twice appears twice, each with its own range.
   */
  declaredCommands(sourceCode: ShellSourceCode): DeclaredCommand[];
  /**
   * Optional edit hook: returns the fix that deletes the single stale
   * declaration `declared` (an entry previously returned by
   * {@link DeclarationConvention.declaredCommands} for the same
   * `sourceCode`), built with the rule's `fixer`. Returns `null` when that
   * declaration cannot be removed safely.
   *
   * A convention without this hook still reports stale declarations; those
   * reports simply carry no autofix.
   */
  removeDeclaration?(
    sourceCode: ShellSourceCode,
    declared: DeclaredCommand,
    fixer: RuleTextEditor,
  ): RuleTextEdit | RuleTextEdit[] | null;
}
