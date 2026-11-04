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
 * The file ESLint is linting, as its rule context names it. A
 * {@link DeclarationConvention} receives it so it can find declarations kept
 * outside the script, such as a per-script sidecar file next to it.
 *
 * A rule's own `context` is a `LintedFile`, so a rule that calls
 * `declaredCommands` passes `context`.
 *
 * @public
 */
export interface LintedFile {
  /**
   * The name ESLint lints the code under (`context.filename`). For a code
   * block a processor extracts from another file it is virtual
   * (`README.md/0_0.sh`).
   */
  readonly filename: string;
  /**
   * The path on disk ESLint associates with the code
   * (`context.physicalFilename`): the file it read, or the file a
   * processor's code block came from. With `--stdin --stdin-filename`, it is
   * the name given on the command line; the code came from standard input,
   * and that file may not exist. Resolve sidecar paths from this one, and
   * treat a missing sidecar as a normal case.
   */
  readonly physicalFilename: string;
  /**
   * ESLint's working directory (`context.cwd`). A relative
   * {@link FileDeclaredCommand.path} is relative to it.
   */
  readonly cwd: string;
}

/**
 * A declaration written in the linted script's own text: the only kind an
 * ESLint fix can edit, because a fix edits only the file being linted.
 *
 * @public
 */
export interface ScriptDeclaredCommand {
  /** Says the declaration is in the script. */
  readonly kind: 'script';
  /** The declared command name, exactly as it would be invoked (`jq`, `docker-compose`). */
  readonly name: string;
  /**
   * The `[start, end)` source range of this declaration, as UTF-16 offsets
   * into `sourceCode.text` (the same coordinates as every node's `range`),
   * with `0 <= start <= end <= sourceCode.text.length`. Rules report a
   * declaration at this range, so it should cover the text that declares
   * this one name and nothing else.
   */
  readonly range: readonly [number, number];
}

/**
 * A declaration written in a file other than the linted script: a per-script
 * sidecar, or a manifest several scripts share. A report about it names the
 * file, and carries no fix, since a fix can only edit the linted script.
 *
 * @public
 */
export interface FileDeclaredCommand {
  /** Says the declaration is in another file. */
  readonly kind: 'file';
  /** The declared command name, exactly as it would be invoked. */
  readonly name: string;
  /**
   * Where a person or a tool should look for the declaration: a path
   * relative to {@link LintedFile.cwd}, or an absolute path. It must be a
   * non-empty single line. Rules name it in their reports as given; they never
   * read it.
   */
  readonly path: string;
  /** The 1-based line of `path` that declares the command, when the convention knows it. */
  readonly line?: number;
}

/**
 * A declaration whose source can only be described in words: there is no
 * range in the script and no path to point at, only a phrase that tells a
 * person where it comes from, such as a list written in the ESLint config, a
 * convention's own constant, or a snapshot of a tool registry. A report about
 * it names the source by `description` and carries no fix.
 *
 * @public
 */
export interface DescribedDeclaredCommand {
  /** Says the declaration's source is described in words, by `description`. */
  readonly kind: 'described';
  /** The declared command name, exactly as it would be invoked. */
  readonly name: string;
  /**
   * Names the source for a person who wants to change the declaration, as a
   * phrase that reads after "declared in": "the web image list in
   * eslint.config.js", "the tool registry snapshot of 2026-11-01". It must be a
   * non-empty single line.
   */
  readonly description: string;
}

/**
 * One command a script declares it depends on, as reported by a
 * {@link DeclarationConvention}. Where the declaration lives is part of what
 * it is, so it is one of three kinds, told apart by the required `kind`:
 * written in the script ({@link ScriptDeclaredCommand}), in another file
 * ({@link FileDeclaredCommand}), or in a source that can only be described in
 * words ({@link DescribedDeclaredCommand}). Only the script kind has a `range`, so
 * narrow on `kind` before reading it.
 *
 * @public
 */
export type DeclaredCommand =
  ScriptDeclaredCommand | FileDeclaredCommand | DescribedDeclaredCommand;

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
 * One convention object serves every file its config entry matches, so its
 * answer must depend only on its arguments and on data it holds, never on
 * which file it saw before. ESLint's `--cache` sees a convention's own
 * enumerable data properties (they are part of the config it hashes) but not
 * files the convention reads while linting.
 *
 * {@link commentPragma} is the reference implementation.
 *
 * @public
 */
export interface DeclarationConvention {
  /**
   * Returns every command the linted file declares, in source order. A name
   * declared twice appears twice, each with its own source. `file` names the
   * file being linted, for a convention whose declarations live beside it;
   * a convention that reads only `sourceCode` can leave it out.
   */
  declaredCommands(sourceCode: ShellSourceCode, file: LintedFile): DeclaredCommand[];
  /**
   * Optional edit hook: returns the fix that deletes the single stale
   * declaration `declared` (an in-script entry previously returned by
   * {@link DeclarationConvention.declaredCommands} for the same
   * `sourceCode`), built with the rule's `fixer`. Returns `null` when that
   * declaration cannot be removed safely.
   *
   * It is only ever called with a {@link ScriptDeclaredCommand}: a fix edits
   * only the linted script, and no edit to the script removes a declaration
   * kept anywhere else.
   *
   * A convention without this hook still reports stale declarations; those
   * reports simply carry no autofix.
   */
  removeDeclaration?(
    sourceCode: ShellSourceCode,
    declared: ScriptDeclaredCommand,
    fixer: RuleTextEditor,
  ): RuleTextEdit | RuleTextEdit[] | null;
  /**
   * Optional hint hook: returns one short sentence that tells a person how to
   * declare `command`, with text they can copy. {@link commentPragma}'s hint says to
   * add `# uses: curl` on a line below the shebang.
   * `sh/no-undeclared-commands` appends it to its report. Following the
   * sentence literally must make that report go away.
   *
   * Return `null` when this convention cannot declare `command` as written
   * (for example, a name its syntax cannot express). The report then falls
   * back to a generic sentence, as it does for a convention without this
   * hook. Anything other than `null` must be a non-empty single-line string.
   */
  declarationHint?(command: string, sourceCode: ShellSourceCode, file: LintedFile): string | null;
}
