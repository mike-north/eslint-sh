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
   * (`README.md/0.sh`).
   */
  readonly filename: string;
  /**
   * The file on disk that holds the code (`context.physicalFilename`). Resolve
   * a sidecar path from this one, so a processor's code block finds the files
   * next to its real file.
   */
  readonly physicalFilename: string;
  /** ESLint's working directory (`context.cwd`), the usual base for a path shown in a report. */
  readonly cwd: string;
}

/**
 * A declaration written in the linted script's own text: the only kind an
 * ESLint fix can edit, because a fix edits only the file being linted.
 *
 * `kind` may be left out. `{ name, range }` is the shape conventions have
 * always returned, so an absent `kind` means exactly `'script'`.
 *
 * @public
 */
export interface ScriptDeclaredCommand {
  /** Says the declaration is in the script. Optional: absent means `'script'`. */
  readonly kind?: 'script';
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
   * The file that declares the command, written as a report should show it:
   * usually relative to {@link LintedFile.cwd}. Rules show it verbatim and
   * never read it.
   */
  readonly path: string;
  /** The 1-based line of `path` that declares the command, when the convention knows it. */
  readonly line?: number;
}

/**
 * A declaration stated by configuration rather than by a file a reader edits
 * beside the script: a list written in the ESLint config, or a convention's
 * own constant. A report about it names the configuration by `description`
 * and carries no fix.
 *
 * @public
 */
export interface ConfigurationDeclaredCommand {
  /** Says the declaration comes from configuration. */
  readonly kind: 'configuration';
  /** The declared command name, exactly as it would be invoked. */
  readonly name: string;
  /**
   * A short phrase naming, for a reader, where in the configuration the
   * command is declared, such as "the web image list in eslint.config.js". A
   * report shows it after "declared in".
   */
  readonly description: string;
}

/**
 * One command a script declares it depends on, as reported by a
 * {@link DeclarationConvention}. Where the declaration lives is part of what
 * it is, so it is one of three kinds, told apart by `kind`: written in the
 * script ({@link ScriptDeclaredCommand}), in another file
 * ({@link FileDeclaredCommand}), or by configuration
 * ({@link ConfigurationDeclaredCommand}). Only the script kind has a `range`,
 * so narrow on `kind` before reading it.
 *
 * @public
 */
export type DeclaredCommand =
  ScriptDeclaredCommand | FileDeclaredCommand | ConfigurationDeclaredCommand;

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
   * written in another file or in configuration.
   *
   * A convention without this hook still reports stale declarations; those
   * reports simply carry no autofix.
   */
  removeDeclaration?(
    sourceCode: ShellSourceCode,
    declared: ScriptDeclaredCommand,
    fixer: RuleTextEditor,
  ): RuleTextEdit | RuleTextEdit[] | null;
}
