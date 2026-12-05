/**
 * ESLint's per-file shell view: source coordinates, grammar-aware analysis and
 * checked syntax edits for rules. The language pipeline owns construction;
 * consumers receive this instance through their rule context.
 * Guard codes distinguish malformed argument shapes, foreign views, inexact
 * ranges and printer content loss. Dependency analysis/printing errors retain
 * their classes, codes and causes.
 */
import {
  ConfigCommentParser,
  Directive,
  TextSourceCodeBase,
  VisitNodeStep,
} from '@eslint/plugin-kit';
import {
  isShellComment,
  projectedComments,
  projectedCoordinates,
  someShellNode,
  syntaxForNode,
  traverseShell,
  viewForSyntax,
  walkShell,
} from './syntax-view.js';
import { cloneSyntax } from './syntax-clone.js';
import type {
  ShellFile as ShFile,
  ShellNode as ShNode,
  ShellNodeOf,
  ShellComment,
} from './syntax-view.js';
import { SourceCoordinates } from './source-coordinates.js';
import type {
  Directive as IDirective,
  DirectiveType,
  FileProblem,
  RulesConfig,
  SourceLocation,
  TraversalStep,
} from '@eslint/core';
import { DashHdoc, Hdoc, SYNTAX_INTERFACES, printSync } from 'sh-ast';
import type { Node as SyntaxNode, PrintOptions, Redirect, Stmt, SyntaxPos } from 'sh-ast';
import type {
  Argv0Resolution,
  ResolveArgv0Options,
  ResolveWordOptions,
  WordFacts,
  WordResolution,
} from 'sh-analysis';
import type { ShellDialect, ShellLanguageOptions } from './shell-language-options.js';
import {
  buildCommandSiteIndex,
  rawCallExprFor,
  resolveSiteArgv0,
  viewCommandInventory,
} from './command-resolution.js';
import type {
  CommandSiteIndex,
  DialectCommandSite,
  ShellCommandInventory,
} from './command-resolution.js';
import { resolvePublicWord } from './word-resolution.js';

/**
 * Subtree edits must cover the original heredoc extents. The printer emits a
 * heredoc's body and delimiter even when the parser ends the target at its
 * header. An empty heredoc has no body position to establish its extent.
 */
function heredocsFitReplacement(target: ShNode, edited: SyntaxNode): boolean {
  const [start, end] = target.range;
  const originalOffsets = new Set<number>();
  const hasDeferredHeredoc = someShellNode(target, (node) => {
    if (node.type !== 'Redirect' || (node.op !== Hdoc && node.op !== DashHdoc)) return false;
    if (node.hdoc === undefined || node.range[0] < start || node.range[1] > end) return true;
    const original = syntaxForNode(node);
    if (original?.Type !== 'Redirect') return true;
    originalOffsets.add(original.OpPos.Offset);
    return false;
  });
  if (hasDeferredHeredoc) return false;

  // Edited records carry their original positions. Each printed heredoc must
  // match a source redirect within the replacement range.
  const pending: unknown[] = [edited];
  const seen = new Set<object>();
  while (pending.length > 0) {
    const current = pending.pop();
    if (
      current === null ||
      typeof current !== 'object' ||
      current instanceof Uint8Array ||
      seen.has(current)
    ) {
      continue;
    }
    seen.add(current);
    if ('Type' in current && current.Type === 'Redirect') {
      const redirect = current as Partial<Redirect>;
      if (redirect.Op === Hdoc || redirect.Op === DashHdoc) {
        const offset = redirect.OpPos?.Offset;
        if (offset === undefined || !originalOffsets.has(offset)) return false;
      }
    }
    const children: unknown[] = Object.values(current);
    for (const child of children) {
      pending.push(child);
    }
  }
  return true;
}

/**
 * Shared instance — `ConfigCommentParser` is stateless (see
 * `@eslint/plugin-kit`'s implementation), so every `ShellSourceCode`
 * instance can safely reuse one parser rather than constructing its own.
 */
const commentParser = new ConfigCommentParser();

/**
 * Builds the regex that selects which `Comment` nodes are directive/inline-
 * config candidates at all, for a given `directivePrefix`. Mirrors
 * `@eslint/json`'s `JSONSourceCode` `INLINE_CONFIG` constant
 * (`/^\s*eslint(?:-enable|-disable(?:(?:-next)?-line)?)?(?:\s|$)/u`)
 * generalized to an arbitrary prefix instead of the literal `"eslint"` —
 * this is what makes `directivePrefix` configurable end to end rather than
 * only in `getDisableDirectives`/`applyInlineConfig`'s own label matching.
 */
function buildInlineConfigPattern(directivePrefix: string): RegExp {
  const escapedPrefix = directivePrefix.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  return new RegExp(`^\\s*${escapedPrefix}(?:-enable|-disable(?:(?:-next)?-line)?)?(?:\\s|$)`, 'u');
}

/**
 * Maps each of the four recognized directive labels (`<prefix>-disable`,
 * `<prefix>-enable`, `<prefix>-disable-next-line`, `<prefix>-disable-line`)
 * to the `DirectiveType` ESLint core expects — computed once per
 * `directivePrefix` rather than re-templated on every comment.
 */
function buildDirectiveLabels(directivePrefix: string): ReadonlyMap<string, DirectiveType> {
  return new Map<string, DirectiveType>([
    [`${directivePrefix}-disable`, 'disable'],
    [`${directivePrefix}-enable`, 'enable'],
    [`${directivePrefix}-disable-next-line`, 'disable-next-line'],
    [`${directivePrefix}-disable-line`, 'disable-line'],
  ]);
}

/**
 * Reads a `Comment` node's text (mvdan/sh's `syntax.Comment.Text`,
 * normalized/lowercased to `text` — verified against a real `parseSync`
 * call: the leading `#` is already excluded, e.g. the source
 * `# eslint-disable-next-line sh/foo -- reason` produces
 * `comment.text === " eslint-disable-next-line sh/foo -- reason"`).
 */
function getCommentText(comment: ShellComment): string {
  return comment.text;
}

/**
 * Length of the line terminator starting at `text[index]` — `2` for `\r\n`,
 * `1` for a lone `\n` or a lone `\r` (classic-Mac style), `0` if `index`
 * isn't the start of a line terminator at all (including end of string).
 * Shared by both the forward-widening check and the preceding-line
 * continuation check in {@link computeUnusedDirectiveFixRange} so both
 * agree on what counts as "a newline" regardless of the file's line-ending
 * convention.
 */
function newlineLengthAt(text: string, index: number): 0 | 1 | 2 {
  if (text[index] === '\n') return 1;
  if (text[index] === '\r') return text[index + 1] === '\n' ? 2 : 1;
  return 0;
}

/**
 * Computes the `.range` to hand `@eslint/plugin-kit`'s `Directive` as its
 * backing `node` (see {@link ShellSourceCode.getDisableDirectives}) so that
 * ESLint core's unused-directive `--fix` (issue #64, criterion 7) removes a
 * whole-line directive comment cleanly instead of leaving a stray
 * whitespace-only line, in the cases where that can be done **without
 * risking a change to the fixed script's behavior**.
 *
 * ESLint core's `apply-disable-directives.js` (`createDirectiveRemoval`)
 * always replaces whatever range `sourceCode.getRange(directive.node)`
 * reports with a single literal `" "` — this is hardcoded, not something a
 * `Language`/`SourceCode` can override. Reporting the comment's own bare
 * range (`[start, end)`, spanning only the `#...` text) therefore autofixes
 * `"echo hi\n# eslint-disable-next-line sh/foo -- x\necho bye\n"` into
 * `"echo hi\n \necho bye\n"`: the forced space lands where the comment was,
 * and the newlines on both sides of it are untouched, leaving a line that
 * contains nothing but that one space.
 *
 * Widening the reported range forward to also swallow the newline
 * *immediately following* the comment turns that same forced single-space
 * insertion into a harmless leading space on the next real line instead of
 * a line of its own — shell ignores leading whitespace before a command, so
 * this has no effect on the fixed script's behavior. This is the **only**
 * direction ever widened, and only when every one of the following holds:
 *
 * - The comment is genuinely alone on its source line (nothing but leading
 *   whitespace precedes it — mvdan/sh's `#` comments always run to end of
 *   line, so nothing but the line terminator can follow it). A directive
 *   trailing real code on the same line (e.g.
 *   `echo hi # eslint-disable-line sh/foo -- x`) keeps the bare range: the
 *   existing "single space where the comment was, code stays on the line"
 *   behavior is already correct there, and widening would eat into the
 *   following line's content instead.
 * - A line terminator (`\n`, `\r\n`, or a lone `\r`) immediately follows the
 *   comment, *and* real content follows that terminator. A directive on the
 *   file's last line with a trailing terminator but nothing after it (e.g.
 *   `"echo hi\n# directive\n"`, EOF right after) has nothing for the forced
 *   space to attach to as a leading space — widening there would only move
 *   the stray-whitespace problem from a line of its own to a trailing space
 *   with no line terminator at all, which is no better.
 * - The physical line immediately preceding the comment's own line does
 *   **not** end in an unescaped (odd count of trailing `\`) line-
 *   continuation backslash. If it does, the comment's line is not a fresh
 *   statement — it's a continuation of the previous logical line — and the
 *   terminator right after the comment is what finally closes that still-
 *   open logical line. Swallowing it would splice whatever follows into
 *   that statement instead of starting a new one (reproduced: a `printf`
 *   command continued with `\` onto a line holding only the directive
 *   comment, followed by `echo bye`, autofixes from printing `<hi>` then
 *   `bye` to printing `<hi>`, `<echo>`, `<bye>` — `echo` and `bye` become
 *   extra `printf` arguments instead of a separate command).
 *
 * Backward widening (attaching the forced space as a *trailing* space on
 * the *previous* line, for a directive on the file's last line with no
 * trailing terminator at all) is deliberately never attempted, even though
 * it would close that one remaining gap: joining the directive's line into
 * whatever precedes it is not generally safe to do from text alone. A
 * heredoc terminator line immediately before the directive is the sharpest
 * counterexample — `"cat <<EOF\nbody\nEOF\n# eslint-disable-next-line ...".`
 * (no trailing newline) would widen back across the newline that terminates
 * the `EOF` line, and the forced single-space replacement respells the
 * terminator as `"EOF "`, which no longer matches `<<EOF` (bash requires the
 * terminator alone on its line); the next lint pass reports "unclosed
 * here-document" and bash itself would read the following content as more
 * heredoc body. An escaped continuation ending the previous line has the
 * same problem in the backward direction. Detecting "the previous line is a
 * heredoc terminator" reliably from text alone isn't tractable here (it
 * depends on quoting/tab-stripping rules this function has no access to);
 * fully safe removal in this one last-line/no-trailing-newline case would
 * need an upstream ESLint core mechanism (e.g. a fixer that can express
 * "remove and also delete one adjacent newline") rather than range
 * manipulation, so this function leaves the bare (non-widened) range there
 * — the pre-existing, but never behavior-changing, whitespace-only-line
 * outcome — rather than risk corrupting the script.
 */
function computeUnusedDirectiveFixRange(comment: ShNode, text: string): [number, number] {
  const [start, end] = comment.range;
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const textBeforeOnLine = text.slice(lineStart, start);

  if (!/^[ \t]*$/u.test(textBeforeOnLine)) {
    return comment.range;
  }

  const newlineLength = newlineLengthAt(text, end);
  if (newlineLength === 0) {
    // Last line, no trailing terminator at all — nothing safe to widen into
    // (see the doc comment's "Backward widening" section).
    return comment.range;
  }

  if (end + newlineLength >= text.length) {
    // A trailing terminator, but nothing follows it — no next line to
    // attach the forced space to as harmless leading whitespace.
    return comment.range;
  }

  if (lineStart > 0) {
    // Find where the *previous* physical line's real content ends (i.e.
    // strip that line's own terminator, which sits directly before
    // `lineStart`) so trailing-backslash counting only looks at content,
    // never at `\n`/`\r`.
    let previousLineContentEnd = lineStart - 1;
    if (text[previousLineContentEnd] === '\n' && text[previousLineContentEnd - 1] === '\r') {
      previousLineContentEnd -= 1;
    }

    let backslashRun = 0;
    let cursor = previousLineContentEnd - 1;
    while (cursor >= 0 && text[cursor] === '\\') {
      backslashRun += 1;
      cursor -= 1;
    }

    if (backslashRun % 2 === 1) {
      // The previous line ends in an unescaped continuation backslash —
      // this comment's line isn't a fresh statement (see the doc comment's
      // continuation bullet).
      return comment.range;
    }
  }

  return [start, end + newlineLength];
}

/**
 * Returns the byte offset of `pos` when it names an exact boundary the parser
 * observed, and throws otherwise. Invalid, recovered, and overflowed positions
 * carry no exact offset (upstream may report zero or a saturated value), so
 * converting them would place a report or fix somewhere the parser never
 * pointed. They are rejected rather than rounded to a nearby boundary.
 *
 * @throws TypeError with `ESLINT_SH_SYNTAX_POSITION` when `pos` is not shaped like an sh-ast `SyntaxPos`.
 * @throws RangeError with `ESLINT_SH_SOURCE_RANGE` when `pos` is invalid, recovered, or overflowed.
 */
function exactByteOffset(pos: SyntaxPos): number {
  const candidate: unknown = pos;
  if (
    typeof candidate !== 'object' ||
    candidate === null ||
    typeof pos.Offset !== 'number' ||
    typeof pos.IsValid !== 'boolean' ||
    typeof pos.IsRecovered !== 'boolean' ||
    typeof pos.OffsetOverflow !== 'boolean'
  ) {
    throw Object.assign(new TypeError('expected an sh-ast SyntaxPos'), {
      code: 'ESLINT_SH_SYNTAX_POSITION',
    });
  }
  if (!pos.IsValid || pos.IsRecovered || pos.OffsetOverflow) {
    throw Object.assign(
      new RangeError(
        `syntax position has no exact source offset (IsValid: ${String(pos.IsValid)}, ` +
          `IsRecovered: ${String(pos.IsRecovered)}, OffsetOverflow: ${String(pos.OffsetOverflow)})`,
      ),
      { code: 'ESLINT_SH_SOURCE_RANGE' },
    );
  }
  return pos.Offset;
}

/**
 * The record types `printSync` accepts as a root: `File`, `Stmt`, `Word`,
 * `Assign`, every `Command` and every `WordPart` (sh-ast's documented
 * supported roots). Any other record makes upstream's printer fail, so
 * {@link ShellSourceCode.getPrintedReplacement} rejects it up front with a
 * `TypeError` that names the type instead of surfacing a printer error.
 */
const printableRootTypes: ReadonlySet<string> = new Set([
  'File',
  'Stmt',
  'Word',
  'Assign',
  ...SYNTAX_INTERFACES.Command,
  ...SYNTAX_INTERFACES.WordPart,
]);

/**
 * Returns `edited`'s record type when it is a printable root, and throws a
 * `TypeError` naming the type otherwise. `edited` is checked as an unknown
 * value because rule code can pass anything.
 */
function printableRootType(edited: SyntaxNode): string {
  const candidate: unknown = edited;
  if (
    typeof candidate !== 'object' ||
    candidate === null ||
    !('Type' in candidate) ||
    typeof candidate.Type !== 'string'
  ) {
    throw Object.assign(new TypeError('expected an sh-ast syntax record to print'), {
      code: 'ESLINT_SH_PRINT_ROOT',
    });
  }
  if (!printableRootTypes.has(candidate.Type)) {
    throw Object.assign(
      new TypeError(
        `cannot print a ${candidate.Type} as a fix: printSync accepts File, Stmt, Word, Assign, ` +
          'Command and WordPart roots',
      ),
      { code: 'ESLINT_SH_PRINT_ROOT' },
    );
  }
  return candidate.Type;
}

/**
 * Whether the printer writes `stmt`'s terminator itself. A background (`&`),
 * coprocess (`|&`) or disowned statement prints its own operator; any other
 * statement prints with no terminator at all, because upstream leaves `;` to
 * the enclosing statement list.
 */
function printsOwnTerminator(stmt: Stmt): boolean {
  return stmt.Background || stmt.Coprocess || stmt.Disown;
}

/**
 * Wraps `comment` in a shallow copy whose `.range` is
 * {@link computeUnusedDirectiveFixRange}'s (possibly widened) range, while
 * every other property — critically `.loc`, which ESLint core also reads
 * off this same object to compute both the "unused directive" warning's
 * reported location and a `disable-next-line` directive's target line — is
 * byte-for-byte `comment`'s own. Widening only `.range` therefore changes
 * what the unused-directive autofix removes without changing where
 * anything is *reported*.
 */
function withUnusedDirectiveFixRange(comment: ShNode, text: string): ShNode {
  const range = computeUnusedDirectiveFixRange(comment, text);
  return range === comment.range ? comment : { ...comment, range };
}

/**
 * `ShellSourceCode` — the `SourceCode` object ESLint uses to work with a
 * parsed shell file. Extends `@eslint/plugin-kit`'s `TextSourceCodeBase`, which
 * already implements `getLoc`/`getRange`/`getText`/`lines` (both by reading
 * the normalized node's own `loc`/`range` fields — see
 * the consumer's source-view contract), `getLocFromIndex`, and
 * `getIndexFromLoc`; this class adds the two members the base class
 * deliberately leaves unimplemented: `traverse()` (base throws "Not
 * implemented") and `getParent()` (base throws "Not implemented", and
 * `getAncestors()` — already implemented generically in terms of
 * `getParent()` — falls out for free).
 *
 * Directive support (`getDisableDirectives`, `getInlineConfigNodes`,
 * `applyInlineConfig`) recognizes all four disable-comment forms
 * (`<prefix>-disable`, `<prefix>-enable`, `<prefix>-disable-line`,
 * `<prefix>-disable-next-line`) plus whole-file inline rule config
 * (bare `<prefix> <rule-config>`), sourced from the tree's `Comment` nodes
 * and parsed with
 * `@eslint/plugin-kit`'s `ConfigCommentParser` — the same building blocks
 * `@eslint/json`'s `JSONSourceCode` uses, generalized so the `<prefix>` is
 * configurable (default `"eslint"`; see `ShellLanguageOptions.directivePrefix`)
 * rather than hardcoded to `"eslint"`.
 *
 * Selector-class support (`matchesSelectorClass`, the six launch esquery
 * classes) is implemented on `ShellLanguage` — see `shell-language.ts` and
 * `selector-classes.ts`.
 *
 * Exported from the package root as a type only. Rules receive the instance
 * from `context.sourceCode`; its constructor is internal language plumbing.
 *
 * Rule-author helpers (`resolveWord`, `resolveWordText`, `getCommandName`,
 * `resolveInvokedCommand`, `getCommandInventory`) answer "is this word statically
 * the string `jq`?", "which command does this invocation run?", and "which
 * commands does this file run, and where?" by delegating to
 * `sh-analysis`. They never reinterpret words themselves, so every rule
 * gets the same answer for the same syntax. `dialect` and `minBashVersion`
 * expose the file's normalized language options.
 *
 * Syntax access (`getSyntax`, `getViewNode`, `getIndexFromSyntaxPos`,
 * `getLocFromSyntaxPos`) reaches behind the lint view to the sh-ast records
 * this file was parsed into: from a view node to its record and back, and
 * from a record's byte positions (such as `BinaryCmd.OpPos`, which the view
 * leaves out) to ESLint coordinates in this file's text.
 *
 * Printed fixes (`getEditableSyntax`, `getPrintedReplacement`) edit an
 * independent copy of a view node's record and print it with sh-ast's
 * printer, returning the source range and text for `fixer.replaceTextRange`.
 *
 * @public
 */
export class ShellSourceCode extends TextSourceCodeBase<{
  LangOptions: ShellLanguageOptions;
  RootNode: ShFile;
  SyntaxElementWithLoc: ShNode;
  ConfigNode: ShellComment;
}> {
  /**
   * Parent-node lookup populated the first time `traverse()` runs. Keyed by
   * node identity (not by range or any other derived key) so it works even
   * for nodes whose range/loc coincide with another node's (e.g. a
   * single-child wrapper).
   */
  readonly #parents = new WeakMap<ShNode, ShNode>();

  /**
   * Cached traversal steps — the lint view is a snapshot independent of later
   * raw syntax edits, so `traverse()` only needs to compute this once (mirroring
   * `@eslint/json`'s `JSONSourceCode`).
   */
  #steps: VisitNodeStep[] | undefined;

  /**
   * The prefix directive/inline-config comments must start with (see
   * `ShellLanguageOptions.directivePrefix`; resolved/defaulted by
   * `ShellLanguage.createSourceCode` before this constructor ever runs).
   */
  readonly #directivePrefix: string;

  /**
   * `<prefix>-disable`/`-enable`/`-disable-line`/`-disable-next-line` → the
   * `DirectiveType` ESLint core expects — computed once from
   * `#directivePrefix` rather than re-templated per comment.
   */
  readonly #directiveLabels: ReadonlyMap<string, DirectiveType>;

  /**
   * Selects which `Comment` nodes are directive/inline-config candidates at
   * all, before `ConfigCommentParser.parseDirective` is even invoked.
   */
  readonly #inlineConfigPattern: RegExp;

  /**
   * Comments in the consumer's child graph. Source-order sorting
   * is required for repeated inline configuration; schema field order does not
   * encode physical source order. The lint view is a stable parse snapshot.
   */
  #comments: ShellComment[] | undefined;

  /**
   * Cached result of {@link ShellSourceCode.getInlineConfigNodes} — ESLint core calls it up
   * to twice per lint run (once directly when warning about disabled inline
   * config, once indirectly via `getDisableDirectives`/`applyInlineConfig`).
   */
  #inlineConfigNodes: ShellComment[] | undefined;

  /** The normalized `languageOptions.dialect` this file was parsed with. */
  readonly #dialect: ShellDialect;

  /** The configured `languageOptions.minBashVersion`, if the config supplied one. */
  readonly #minBashVersion: string | undefined;

  /** This file's coordinate index; see `#textCoordinates`. */
  #ownCoordinates: SourceCoordinates | undefined;

  /**
   * Every command site in this file, from one `enumerateCommands` call over
   * the original syntax, built the first time a command helper needs it and
   * reused for the rest of the lint run. Files whose rules never ask a
   * command question never pay for (or fail on) enumeration.
   */
  #commandSites: CommandSiteIndex | undefined;

  /**
   * {@link ShellSourceCode.getCommandInventory}'s answer: the index's sites in
   * view terms, built once from `#commandSites` so every caller shares one
   * frozen array.
   */
  #commandSiteViews: ShellCommandInventory | undefined;

  constructor(options: {
    text: string;
    ast: ShFile;
    directivePrefix?: string;
    dialect?: ShellDialect;
    minBashVersion?: string;
  }) {
    super(options);
    // Defensive defaults for direct construction outside the `ShellLanguage`
    // pipeline (e.g. unit tests) — `ShellLanguage.createSourceCode` always
    // supplies the already-normalized, defaulted values.
    this.#directivePrefix = options.directivePrefix ?? 'eslint';
    this.#dialect = options.dialect ?? 'bash';
    this.#minBashVersion = options.minBashVersion;
    this.#directiveLabels = buildDirectiveLabels(this.#directivePrefix);
    this.#inlineConfigPattern = buildInlineConfigPattern(this.#directivePrefix);
  }

  /**
   * The shell dialect this file was parsed as: the normalized
   * `languageOptions.dialect`, which defaults to `"bash"` when the config
   * leaves it unset. Rules use it to gate dialect-specific checks.
   */
  get dialect(): ShellDialect {
    return this.#dialect;
  }

  /**
   * The configured `languageOptions.minBashVersion` (a `MAJOR[.MINOR]` string
   * such as `"3.2"`), or `undefined` when the config does not set one. The
   * script must support this Bash and every newer release. The parser never
   * reads it; compatibility rules use it as a floor with no upper limit.
   */
  get minBashVersion(): string | undefined {
    return this.#minBashVersion;
  }

  /**
   * The one-based location of a UTF-16 `index` in this file's text, where
   * `index` may be anywhere from 0 to `text.length`. CRLF counts as one line
   * break.
   *
   * Overrides the base class, which measures every index from the root
   * node's own start and so assumes the root spans the whole text. A shell
   * file's root starts at its first statement or comment, so the base answer
   * was shifted by any leading blank lines or indentation.
   *
   * @throws TypeError with `ESLINT_SH_SOURCE_INDEX` when `index` is not a number.
   * @throws RangeError with `ESLINT_SH_SOURCE_RANGE` when `index` is not an integer from 0 to `text.length`.
   */
  override getLocFromIndex(index: number): { line: number; column: number } {
    if (typeof index !== 'number') {
      throw Object.assign(new TypeError('Expected `index` to be a number.'), {
        code: 'ESLINT_SH_SOURCE_INDEX',
      });
    }
    const { line, column } = this.#textCoordinates().atIndex(index);
    return { line, column };
  }

  /**
   * The UTF-16 index of a one-based `loc` in this file's text: the inverse of
   * {@link ShellSourceCode.getLocFromIndex}. The column may name any position
   * on its line up to and including the line break.
   *
   * Overrides the base class for the same reason as `getLocFromIndex`.
   *
   * @throws TypeError with `ESLINT_SH_SOURCE_LOCATION` when `loc` is not an object with numeric `line` and `column`.
   * @throws RangeError with `ESLINT_SH_SOURCE_RANGE` when `loc` is not inside the text.
   */
  override getIndexFromLoc(loc: { line: number; column: number }): number {
    if (
      typeof loc !== 'object' ||
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- callers may be untyped JavaScript
      loc === null ||
      typeof loc.line !== 'number' ||
      typeof loc.column !== 'number'
    ) {
      throw Object.assign(
        new TypeError(
          'Expected `loc` to be an object with numeric `line` and `column` properties.',
        ),
        { code: 'ESLINT_SH_SOURCE_LOCATION' },
      );
    }
    return this.#textCoordinates().indexAt(loc.line, loc.column);
  }

  /**
   * The coordinate index of this file's text: the one the language built while
   * parsing, or, for a source code constructed directly, one built from the
   * text on first use.
   */
  #textCoordinates(): SourceCoordinates {
    this.#ownCoordinates ??= projectedCoordinates(this.ast) ?? new SourceCoordinates(this.text);
    return this.#ownCoordinates;
  }

  /**
   * Resolves a lint-view word using its original syntax and grammar position.
   * `sh-analysis` owns static-word interpretation and dynamic reasons; this
   * method supplies the lint tree's position-based policy, without executing shell.
   *
   * Without explicit options, `CallExpr.args` use command-argument context.
   * An ordinary argument such as `a:~/bin` is literal in that context, while
   * `PATH=a:~/bin` is dynamic because Bash can expand the tilde in an
   * assignment-shaped argument. Other positions use the analyzer's
   * conservative default, which also considers assignment-value expansion.
   * Explicit options override the context defaults. Resolution uses the parsed dialect.
   * Since sh-analysis 0.3, a top-level escaped literal can return `unsupported`
   * when the analyzer receives no context. For the assignment value in
   * `label=a\ b`, pass `{ context: 'assignment-value' }` to resolve `a b`.
   *
   * @param word - A parsed Word from the lint view.
   * @param options - Explicit analysis policy overriding grammar defaults.
   * @returns Static text or the analyzer's reason the word is dynamic.
   * @throws TypeError with `ESLINT_SH_WORD_NODE` when the word has no associated parsed shell syntax.
   * @public
   */
  resolveWord(word: ShellNodeOf<'Word'>, options?: ResolveWordOptions): WordResolution {
    return resolvePublicWord(this, word, options);
  }

  /**
   * The text-only form of {@link ShellSourceCode.resolveWord}: returns its text
   * exactly when static, otherwise `null`. Both methods share one policy path
   * through `sh-analysis`.
   *
   * @param word - A parsed Word from the lint view.
   * @param options - Explicit analysis policy overriding grammar defaults.
   * @returns The resolved text, or `null` when the word is not static.
   * @throws TypeError with `ESLINT_SH_WORD_NODE` when `word` is not a parsed shell `Word`.
   * @public
   */
  resolveWordText(word: ShellNodeOf<'Word'>, options?: ResolveWordOptions): string | null {
    const resolution = this.resolveWord(word, options);
    return resolution.static ? resolution.text : null;
  }

  /**
   * Returns the static text of `callExpr`'s command word (`argv[0]`) as
   * written, or `null` when that word is dynamic or absent. Transparent
   * wrappers are **not** followed: `sudo rm x` yields `"sudo"`. Use
   * {@link ShellSourceCode.resolveInvokedCommand} for the command a wrapper
   * chain actually runs.
   *
   * Delegates to `sh-analysis`: the answer is the `argv0` resolution of the
   * `CommandSite` that `enumerateCommands` reports for this `CallExpr` in this
   * file. Leading `VAR=val` assignments are not part of argv, so
   * `FOO=1 jq .` yields `"jq"`. An assignment-only statement (`FOO=1`) has no
   * argv0 and no `CommandSite`, and yields `null`.
   *
   * @param callExpr - A parsed `CallExpr` node from this file's lint tree.
   * @returns The command word's static text, or `null`.
   * @throws TypeError with `ESLINT_SH_CALL_NODE` when `callExpr` is not a parsed shell `CallExpr`.
   * @throws `ShAnalyzeMaxDepthError` (`SH_ANALYSIS_MAX_DEPTH`, from `sh-analysis`) when this file's
   * nesting exceeds analysis's recursion guard; see
   * {@link ShellSourceCode.resolveInvokedCommand}.
   */
  getCommandName(callExpr: ShellNodeOf<'CallExpr'>): string | null {
    const argv0 = this.#commandSiteFor(callExpr)?.argv0;
    return argv0?.static ? argv0.text : null;
  }

  /**
   * Follows `callExpr`'s argv0 through transparent wrappers (`env`, `sudo`,
   * `nohup`, `exec`, …) and returns `sh-analysis`'s full `resolveArgv0`
   * result, or `null` for a `CallExpr` that has no `CommandSite` (an
   * assignment-only statement such as `FOO=1`).
   *
   * Delegates to `resolveArgv0` with the `CommandSite` that `enumerateCommands`
   * reports for this `CallExpr` in this file. A wrapper that accepts assignments
   * can skip a fixed scalar assignment prefix when the operand is known to
   * occupy one field, even if the value is dynamic. For example,
   * `env PATH=a:~/bin printf hi` resolves to `printf`. Read the effective
   * command's name as `res.effective.static ? res.effective.text : null`.
   * `sudo -u x "$prog"` and `exec "$@"` have a non-static `effective` with
   * reason `expansion`; `env -S '…'` and `bash -c '…'` have reason
   * `embedded-command`; `chain`
   * lists every word resolved along the way, outermost wrapper first, and
   * `chainIndices` gives each entry's position in the command's `argv` (as
   * {@link ShellSourceCode.getCommandInventory} reports it). When `effective` is
   * static, the effective command's arguments are
   * `argv.slice(chainIndices.at(-1)! + 1)`: every entry after the effective
   * command's own index. For basename matching, check that `effective` is
   * the same object as `argvFacts[index].resolution` on the inventory site.
   * A non-static word reached through a wrapper may still be an operand
   * whose role is unresolved. A known `basename` supplies its `text` even
   * with a dynamic directory.
   * If the basename fact is unknown and `effective` is static, its `text`
   * supplies the whole path.
   * For an interpreter command string the final chain
   * index instead locates the selector flag; the interpreter is in `chain.at(-2)`.
   * `embeddedCommandInterpreters: []` retains the interpreter as the static
   * effective command when a policy needs program identity. Utility wrappers
   * can match absolute-path basenames; `shellBuiltin: true` entries require
   * exact names, so external paths do not acquire in-process semantics.
   *
   * Enumeration runs once per file, the first time any command helper is
   * called. If the file's nesting exceeds `enumerateCommands`'s recursion
   * guard, its `ShAnalyzeMaxDepthError` propagates unchanged and ESLint
   * reports the rule as crashed for that file. That fails closed: a partial
   * index would silently omit real commands.
   *
   * @param callExpr - A parsed `CallExpr` node from this file's lint tree.
   * @param options - Wrapper and interpreter settings. Resolution uses the parsed dialect.
   * `transparentWrappers` replaces `sh-analysis`'s
   * `DEFAULT_TRANSPARENT_WRAPPERS`; spread the defaults into the array to
   * extend them instead.
   * @returns The resolution, or `null` when `callExpr` invokes no command.
   * @throws TypeError with `ESLINT_SH_CALL_NODE` when `callExpr` is not a parsed shell `CallExpr`.
   * @throws `ShAnalyzeMaxDepthError` (`SH_ANALYSIS_MAX_DEPTH`, from `sh-analysis`) when this file's
   * nesting exceeds analysis's recursion guard.
   * @throws `ShAnalyzeInvalidWrapperSpecError` (`SH_ANALYSIS_INVALID_WRAPPER_SPEC`, from `sh-analysis`) when
   * `options.transparentWrappers` contains a malformed entry.
   */
  resolveInvokedCommand(
    callExpr: ShellNodeOf<'CallExpr'>,
    options?: ResolveArgv0Options,
  ): Argv0Resolution | null {
    const site = this.#commandSiteFor(callExpr);
    return site ? resolveSiteArgv0(site, options) : null;
  }

  /**
   * Returns represented command sites and explicit opaque execution boundaries.
   * Both retain original node identity in this file's UTF-16 ESLint view. This
   * adapter maps sh-analysis observations without parsing text or choosing policy.
   *
   * The inventory and observation data are frozen and shared across rules; view
   * nodes retain ESLint's ordinary mutable-node contract. Enumeration runs once,
   * lazily, shared with getCommandName and resolveInvokedCommand. Analysis errors
   * propagate unchanged rather than returning a partial inventory.
   *
   * A known-command policy may inspect `commands`; any assertion of execution
   * completeness must also account for `uncertainties` and its own dynamic-code
   * assumptions. Empty commands with nonempty uncertainties never proves no execution.
   */
  getCommandInventory(): ShellCommandInventory {
    this.#commandSiteViews ??= viewCommandInventory(this.ast, this.#getCommandSiteIndex());
    return this.#commandSiteViews;
  }

  /**
   * Returns the sh-ast record `node` was projected from: this file's original
   * parse of `node`, with every field the lint view leaves out, including
   * named token positions such as `BinaryCmd.OpPos`, `Stmt.Semicolon` and
   * `Redirect.OpPos`. Pass those positions to
   * {@link ShellSourceCode.getIndexFromSyntaxPos} or
   * {@link ShellSourceCode.getLocFromSyntaxPos} to report on them, or pass the
   * record to an `sh-analysis` function.
   *
   * The returned record is read-only by contract. It is the language's
   * original parse, shared by every rule and helper linting this file, and
   * mutating it is unsupported: helpers such as
   * {@link ShellSourceCode.resolveWordText} read the same record and would see
   * the edit. It is not frozen, so a write does not throw. Make edits on an
   * editable copy from {@link ShellSourceCode.getEditableSyntax} instead.
   *
   * @param node - A view node from this file's lint tree.
   * @returns The original sh-ast record, or `undefined` when `node` has none
   * in this file: an auxiliary view (a record whose type is not an sh-ast
   * `Node`, such as the `Slice` of `${x:1:2}`), a view node from another
   * file's tree, or an
   * object that did not come from the parser.
   */
  getSyntax(node: ShNode): SyntaxNode | undefined {
    const syntax = syntaxForNode(node);
    // A view node of another file also has a record; it is not this file's.
    return syntax !== undefined && viewForSyntax(this.ast, syntax) === node ? syntax : undefined;
  }

  /**
   * Returns the lint view node projected from `syntax`: the inverse of
   * {@link ShellSourceCode.getSyntax}. The result is the same object (`===`)
   * ESLint passes to rule visitors, so it can be passed to
   * `context.report()`. Use it to come back to the view after navigating the
   * original records, for example from a `Stmt` record's `Cmd`.
   *
   * Lookup is by object identity, so only the parser's own records match.
   * sh-ast's `walk` passes its callback a fresh copy of each comment stored
   * on a `Stmt`, `CaseItem` or `ArrayElem`, as Go's `syntax.Walk` does, so
   * those `Comment` copies have no view node. Read the stored comment from
   * the record's `Comments` array instead.
   *
   * @param syntax - An sh-ast `Node` record from this file's original parse.
   * @returns The view node, or `undefined` for any other record, including a
   * copy of one of this file's records (such as a `structuredClone`) and a
   * record from another parse.
   */
  getViewNode(syntax: SyntaxNode): ShNode | undefined {
    return viewForSyntax(this.ast, syntax);
  }

  /**
   * Returns an independent, editable deep copy of the sh-ast record `node`
   * was parsed from: the first half of a printed fix. Edit the copy, then pass
   * it to {@link ShellSourceCode.getPrintedReplacement}.
   *
   * The copy is what `structuredClone` of the record
   * {@link ShellSourceCode.getSyntax} returns would be, which sh-ast documents
   * and tests as the supported way to make an independent editable copy of a
   * syntax subtree (sh-ast 0.7.0 README, "Editing and printing"), so no second
   * parse is involved. It is made without recursion per tree level, so a
   * subtree of any depth can be copied. The copy owns its records,
   * arrays, positions and byte buffers. Editing it leaves this file's original
   * syntax, its lint view, its cached traversal and the answers of view-aware
   * helpers such as {@link ShellSourceCode.resolveWord} and
   * {@link ShellSourceCode.resolveWordText} unchanged. Each call returns a new
   * copy.
   *
   * The copy's position fields keep their original values, and the copy has
   * no view node: {@link ShellSourceCode.getViewNode},
   * {@link ShellSourceCode.getIndexFromSyntaxPos} and the parse's position
   * snapshot describe the original source, not the edit. Keep `node` to know
   * which source range the fix replaces.
   *
   * @param node - A view node from this file's lint tree.
   * @returns A deep copy of `node`'s original sh-ast record.
   * @throws TypeError with `ESLINT_SH_FOREIGN_VIEW_NODE` when `node` has no original record in this file: an
   * auxiliary view (such as the `Slice` of `${x:1:2}`), a view node of another
   * file, or an object that did not come from the parser.
   */
  getEditableSyntax(node: ShNode): SyntaxNode {
    return cloneSyntax(this.#originalSyntaxFor(node));
  }

  /**
   * Prints `edited` with sh-ast's `printSync` and pairs the text with the
   * source range it replaces, so a printed fix is
   * `fix: (fixer) => fixer.replaceTextRange(r.range, r.text)`. `edited` is
   * usually a copy from {@link ShellSourceCode.getEditableSyntax} of `node`
   * or of one of its ancestors.
   *
   * The range is `node.range`, except that a `File` root replaces the whole
   * text (`[0, text.length]`) whatever `node` is, which allows whole-file
   * regeneration. `options` is passed to `printSync` unchanged.
   * A `File` root can cover deferred heredocs outside a subtree. If a
   * carriage return may belong to a heredoc, printing is refused even for a
   * `File` root because the parser can interpret it as part of a line ending.
   * The printer must also preserve the positions of carriage returns in
   * the replaced text, including inside quoted words.
   *
   * The printer formats; it does not replay the source. Its output starts at
   * column 0 and indents nested lines with upstream's indentation (tabs by
   * default, `Indent` spaces when `options.Indent` is set). Replacing a
   * multi-line root nested inside other code, such as an `if` statement in a
   * function body, therefore keeps the shell meaning but may change the
   * formatting of its lines. Use a `Word` or `WordPart` root for a surgical
   * fix that leaves the surrounding source as written.
   *
   * A `Stmt` root is adjusted so its text matches `node.range`. A statement's
   * own leading and trailing comments lie outside its range, so they are not
   * printed (the copy passed in is not modified). When `node` is a statement
   * whose range ends in its `;` or `&` terminator, upstream prints the
   * statement without a `;`, so a `;` is appended unless the edited statement
   * prints its own `&`, `|&` or disown operator. Without this, replacing `a`
   * in `a; b` would produce `a b`.
   *
   * @param node - A view node from this file's lint tree: the node the fix
   * replaces.
   * @param edited - The record to print: a `File`, `Stmt`, `Word`, `Assign`,
   * `Command` or `WordPart`.
   * @param options - Forwarded to `printSync` unchanged.
   * @returns The range to replace and the printed text to put there.
   * @throws TypeError with `ESLINT_SH_FOREIGN_VIEW_NODE` when `node` has no original record in this file (see
   * {@link ShellSourceCode.getEditableSyntax}), when `edited` is not a
   * printable root (`ESLINT_SH_PRINT_ROOT`; the message names its type), or when the printer's output
   * is not valid UTF-8 (`ESLINT_SH_PRINT_ENCODING`), or a subtree replacement cannot cover the original
   * or edited heredocs (`ESLINT_SH_PRINT_HEREDOC_RANGE`), or the replacement could
   * lose a carriage return in a heredoc (`ESLINT_SH_PRINT_HEREDOC_TEXT`), or the
   * positions of carriage returns in the replacement differ from the source
   * (`ESLINT_SH_PRINT_UNSAFE_TEXT`). Non-UTF-8 output comes back from `printSync`
   * as a `Uint8Array` and is never decoded lossily into a fix.
   * @throws `PrintError` (`SH_AST_SYNTAX_PRINT`), `PrintPanicError` (`SH_AST_SYNTAX_PRINT_PANIC`),
   * or `InputError` (`SH_AST_SYNTAX_INPUT`), passed through unchanged from sh-ast, when upstream's
   * printer fails for `edited` or `options`.
   */
  getPrintedReplacement(
    node: ShNode,
    edited: SyntaxNode,
    options?: PrintOptions,
  ): { range: [number, number]; text: string } {
    const original = this.#originalSyntaxFor(node);
    const rootType = printableRootType(edited);
    const root = edited.Type === 'Stmt' ? { ...edited, Comments: null } : edited;
    if (
      rootType !== 'File' &&
      (this.#intersectsEnclosingHeredocHeader(node) || !heredocsFitReplacement(node, root))
    ) {
      throw Object.assign(
        new TypeError('cannot print a subtree fix without its complete heredocs'),
        { code: 'ESLINT_SH_PRINT_HEREDOC_RANGE' },
      );
    }
    const target = rootType === 'File' ? this.ast : node;
    if (this.#hasHeredocCarriageReturn(target)) {
      throw Object.assign(
        new TypeError('cannot print a replacement that may lose a carriage return in a heredoc'),
        { code: 'ESLINT_SH_PRINT_HEREDOC_TEXT' },
      );
    }
    const printed = printSync(root, options);
    if (typeof printed !== 'string') {
      throw Object.assign(
        new TypeError(
          'printSync produced output that is not valid UTF-8; a text fix cannot hold it without ' +
            'lossy decoding',
        ),
        { code: 'ESLINT_SH_PRINT_ENCODING' },
      );
    }
    const range: [number, number] =
      rootType === 'File' ? [0, this.text.length] : [node.range[0], node.range[1]];
    const source = this.text.slice(...range);
    let originalCr = source.indexOf('\r');
    let printedCr = printed.indexOf('\r');
    while (originalCr !== -1 && originalCr === printedCr) {
      originalCr = source.indexOf('\r', originalCr + 1);
      printedCr = printed.indexOf('\r', printedCr + 1);
    }
    if (originalCr !== printedCr) {
      throw Object.assign(
        new TypeError('cannot print a replacement that changes the positions of carriage returns'),
        { code: 'ESLINT_SH_PRINT_UNSAFE_TEXT' },
      );
    }
    const dropsTerminator =
      edited.Type === 'Stmt' &&
      original.Type === 'Stmt' &&
      original.Semicolon.IsValid &&
      !printsOwnTerminator(edited);
    return {
      range,
      text: dropsTerminator ? `${printed};` : printed,
    };
  }

  /** Refuse when the parser may have normalized a carriage return in a heredoc. */
  #hasHeredocCarriageReturn(target: ShNode): boolean {
    let first: number | undefined;
    return someShellNode(target, (node) => {
      if (node.type !== 'Redirect' || (node.op !== Hdoc && node.op !== DashHdoc)) return false;
      first ??= this.text.indexOf('\r', target.range[0]);
      if (first === -1) return false;
      const carriageReturn =
        first >= node.range[0] ? first : this.text.indexOf('\r', node.range[0]);
      // A CR can sit at the projected end of the delimiter, or the parser may
      // have treated that delimiter as the start of an empty heredoc and supplied no body extent.
      const end = node.hdoc === undefined ? this.text.length : node.range[1];
      return carriageReturn !== -1 && carriageReturn <= end;
    });
  }

  /** A statement owns its redirects even when their headers sit between command arguments. */
  #intersectsEnclosingHeredocHeader(node: ShNode): boolean {
    const [start, end] = node.range;
    for (let owner = this.getParent(node); owner !== undefined; owner = this.getParent(owner)) {
      if (owner.type !== 'Stmt') continue;
      for (const redirect of owner.redirs) {
        if (redirect.op !== Hdoc && redirect.op !== DashHdoc) continue;
        const headerEnd = redirect.word?.range[1] ?? redirect.range[1];
        if (start < headerEnd && redirect.range[0] < end) return true;
      }
    }
    return false;
  }

  /**
   * `node`'s original record in this file, or a `TypeError` when it has none,
   * so the printed-fix helpers never copy or replace a range they cannot tie
   * to this file's parse.
   */
  #originalSyntaxFor(node: ShNode): SyntaxNode {
    const syntax = this.getSyntax(node);
    if (syntax === undefined) {
      throw Object.assign(
        new TypeError(
          'expected a view node parsed from this file; auxiliary views, view nodes of other ' +
            'files and objects that did not come from the parser have no original syntax',
        ),
        { code: 'ESLINT_SH_FOREIGN_VIEW_NODE' },
      );
    }
    return syntax;
  }

  /**
   * Converts a byte position from this file's original parse into the
   * UTF-16 index ESLint uses for `range` and `text.slice`. sh-ast positions
   * count UTF-8 bytes, so a raw `Offset` is wrong for any source with
   * non-ASCII text before it. For example, in `echo 🎉 && echo 中文`,
   * `getIndexFromSyntaxPos(binaryCmd.OpPos)` is the index where `&&` starts.
   *
   * The conversion is only correct for positions of this file's original
   * parse, as read from {@link ShellSourceCode.getSyntax}'s records. The live
   * positions of an edited or copied tree describe that edit, not this
   * source.
   *
   * @param pos - A `SyntaxPos` from one of this file's original records.
   * @returns The UTF-16 index of `pos` in this file's text.
   * @throws RangeError with `ESLINT_SH_SOURCE_RANGE` when `pos` is invalid (`IsValid === false`), recovered
   * (`IsRecovered === true`), or overflowed (`OffsetOverflow === true`), or
   * when its offset is not a UTF-8 character boundary of this source. Such a
   * position is never rounded to a nearby boundary.
   * @throws TypeError with `ESLINT_SH_SYNTAX_POSITION` when `pos` is not a `SyntaxPos`, or when this source
   * code's tree was not built by this language's parser (`ESLINT_SH_FILE_NODE`).
   */
  getIndexFromSyntaxPos(pos: SyntaxPos): number {
    return this.#coordinateAt(pos).index;
  }

  /**
   * Converts a byte position from this file's original parse into a one-based
   * ESLint location, the shape `context.report({ loc })` takes. The column
   * counts UTF-16 code units, not bytes, and CRLF counts as one line break.
   * Same contract as {@link ShellSourceCode.getIndexFromSyntaxPos}.
   *
   * @param pos - A `SyntaxPos` from one of this file's original records.
   * @returns The one-based line and UTF-16 column of `pos`.
   * @throws RangeError with `ESLINT_SH_SOURCE_RANGE` when `pos` is invalid, recovered, or overflowed, or
   * when its offset is not a UTF-8 character boundary of this source.
   * @throws TypeError with `ESLINT_SH_SYNTAX_POSITION` when `pos` is not a `SyntaxPos`, or when this source
   * code's tree was not built by this language's parser (`ESLINT_SH_FILE_NODE`).
   */
  getLocFromSyntaxPos(pos: SyntaxPos): { line: number; column: number } {
    const { line, column } = this.#coordinateAt(pos);
    return { line, column };
  }

  /**
   * Converts `pos` with the coordinate index projection built for this
   * file's source, so the file pays for one index however many positions
   * rules convert.
   */
  #coordinateAt(pos: SyntaxPos): { index: number; line: number; column: number } {
    const coordinates = projectedCoordinates(this.ast);
    if (coordinates === undefined) {
      throw Object.assign(
        new TypeError('expected a parsed shell File from this language adapter'),
        { code: 'ESLINT_SH_FILE_NODE' },
      );
    }
    return coordinates.fromByteOffset(exactByteOffset(pos));
  }

  /** This file's command-site index, built by one `enumerateCommands` call on first use. */
  #getCommandSiteIndex(): CommandSiteIndex {
    this.#commandSites ??= buildCommandSiteIndex(this.ast, this.dialect);
    return this.#commandSites;
  }

  /**
   * Looks up `callExpr`'s `CommandSite` in this file's lazily built index.
   * The `CallExpr` is validated before the index is built, so a misuse
   * reports `TypeError` rather than an unrelated analysis error.
   */
  #commandSiteFor(callExpr: ShNode): DialectCommandSite | undefined {
    const raw = rawCallExprFor(callExpr);
    return this.#getCommandSiteIndex().byNode.get(raw);
  }

  /** Returns inventory facts for parsed command arguments. @internal */
  getCommandArgumentFacts(callExpr: ShellNodeOf<'CallExpr'>): readonly WordFacts[] | undefined {
    return this.#commandSiteFor(callExpr)?.argvFacts;
  }

  /**
   * Returns the parent of `node`, or `undefined` for the root `File` node
   * (or any node visited before `traverse()` has run once). ESLint always
   * calls `traverse()` before any rule can call `getParent`/`getAncestors`,
   * so in practice the map is always populated by the time a rule observes
   * it.
   */
  getParent(node: ShNode): ShNode | undefined {
    return this.#parents.get(node);
  }

  /**
   * Produces the enter/exit steps ESLint uses for selectors and ancestor lookup.
   * Child keys describe the consumer view, including its auxiliary records.
   * This callback protocol is ESLint's, independent of upstream syntax.Walk.
   */
  traverse(): Iterable<TraversalStep> {
    if (this.#steps) {
      return this.#steps.values();
    }

    const steps: VisitNodeStep[] = [];
    this.#steps = steps;

    traverseShell(this.ast, {
      enter: (node, parent) => {
        if (parent) {
          this.#parents.set(node, parent);
        }
        steps.push(new VisitNodeStep({ target: node, phase: 1, args: [node, parent] }));
      },
      exit: (node, parent) => {
        steps.push(new VisitNodeStep({ target: node, phase: 2, args: [node, parent] }));
      },
    });

    return steps.values();
  }

  /**
   * Returns retained comments in source order. Reflection-field order can place
   * a later enclosing comment before an earlier nested comment, so sort by the
   * exact derived source span before directive and inline-config processing.
   *
   * A tree built by the parser already recorded its comments during projection,
   * so no extra tree walk is needed. Only a tree constructed some other way
   * (for example, passed directly to the constructor) is walked to find them.
   */
  #getComments(): ShellComment[] {
    if (!this.#comments) {
      const projected = projectedComments(this.ast);
      const comments: ShellComment[] = projected === undefined ? [] : [...projected];
      if (projected === undefined) {
        walkShell(this.ast, (node) => {
          if (isShellComment(node)) {
            comments.push(node);
          }
        });
      }
      comments.sort((a, b) => a.range[0] - b.range[0] || a.range[1] - b.range[1]);
      this.#comments = comments;
    }
    return this.#comments;
  }

  /**
   * Returns every `Comment` node whose text is a directive or inline-config
   * candidate for this source code's `directivePrefix` — the pool both
   * {@link ShellSourceCode.getDisableDirectives} and {@link ShellSourceCode.applyInlineConfig} draw from,
   * and the array ESLint core itself asks for directly (to warn "has no
   * effect" when `linterOptions.noInlineConfig` is set — see
   * `eslint`'s `lib/linter/linter.js`, the `warnInlineConfig` branch).
   */
  getInlineConfigNodes(): ShellComment[] {
    this.#inlineConfigNodes ??= this.#getComments().filter((comment) =>
      this.#inlineConfigPattern.test(getCommentText(comment)),
    );
    return this.#inlineConfigNodes;
  }

  /**
   * Returns the disable/enable directives found among
   * {@link ShellSourceCode.getInlineConfigNodes}'s comments, recognizing all four forms —
   * `<prefix>-disable`, `<prefix>-enable`, `<prefix>-disable-line`,
   * `<prefix>-disable-next-line` — with `-- justification` capture, per the
   * `@eslint/core` `Directive` contract. Mirrors `@eslint/json`'s
   * `JSONSourceCode.getDisableDirectives` (verified against its published
   * source as the named ecosystem precedent), generalized to a configurable
   * prefix instead of the hardcoded `"eslint"` label.
   *
   * Diagnostics about a directive should use the node's location. Its range may extend beyond the
   * comment so ESLint can remove an unused directive cleanly.
   *
   * Unlike `JSONSourceCode` (whose block comments can span multiple
   * physical lines, making `<prefix>-disable-line` spanning lines a real,
   * reportable problem), mvdan/sh's `#` line comments cannot contain an
   * embedded newline — the parser always terminates a comment at end of
   * line — so that particular problem can never arise here and is not
   * checked for.
   */
  getDisableDirectives(): { directives: IDirective[]; problems: FileProblem[] } {
    const problems: FileProblem[] = [];
    const directives: IDirective[] = [];

    for (const comment of this.getInlineConfigNodes()) {
      const parsed = commentParser.parseDirective(getCommentText(comment));
      if (!parsed) {
        continue;
      }

      const directiveType = this.#directiveLabels.get(parsed.label);
      if (directiveType) {
        directives.push(
          new Directive({
            type: directiveType,
            node: withUnusedDirectiveFixRange(comment, this.text),
            value: parsed.value,
            justification: parsed.justification,
          }),
        );
      }
    }

    return { problems, directives };
  }

  /**
   * Returns the whole-file inline rule configuration found among
   * {@link ShellSourceCode.getInlineConfigNodes}'s comments — a bare `<prefix> <rule-config>`
   * comment (e.g. `# eslint sh/rule-a: "error"`), parsed with
   * `ConfigCommentParser.parseJSONLikeConfig`. Mirrors `@eslint/json`'s
   * `JSONSourceCode.applyInlineConfig`. This is the surface
   * `linterOptions.noInlineConfig: true` suppresses (ESLint core skips
   * calling this method — and `getDisableDirectives`, together, since both
   * are gated by the same flag in `eslint`'s own `linter.js` — and instead
   * calls `getInlineConfigNodes` to emit a "has no effect" warning per
   * comment).
   */
  applyInlineConfig(): {
    configs: { config: { rules: RulesConfig }; loc: SourceLocation }[];
    problems: FileProblem[];
  } {
    const problems: FileProblem[] = [];
    const configs: { config: { rules: RulesConfig }; loc: SourceLocation }[] = [];

    for (const comment of this.getInlineConfigNodes()) {
      const parsed = commentParser.parseDirective(getCommentText(comment));
      if (parsed?.label !== this.#directivePrefix) {
        continue;
      }

      const parseResult = commentParser.parseJSONLikeConfig(parsed.value);
      const loc = this.getLoc(comment);
      if (parseResult.ok) {
        configs.push({ config: { rules: parseResult.config }, loc });
      } else {
        problems.push({ ruleId: null, message: parseResult.error.message, loc });
      }
    }

    return { configs, problems };
  }
}
