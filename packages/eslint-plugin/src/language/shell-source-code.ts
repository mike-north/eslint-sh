import {
  ConfigCommentParser,
  Directive,
  TextSourceCodeBase,
  VisitNodeStep,
} from '@eslint/plugin-kit';
import { visitorKeys as shellVisitorKeys, walk } from 'sh-ast';
import type { ShFile, ShNode, ShNodes } from 'sh-ast';
import type {
  Directive as IDirective,
  DirectiveType,
  FileProblem,
  RulesConfig,
  SourceLocation,
  TraversalStep,
} from '@eslint/core';
import type { ShellLanguageOptions } from './shell-language-options.js';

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
 * `ShNode`'s index signature types every field `unknown`, so this narrows
 * defensively rather than assuming the shape.
 */
function getCommentText(comment: ShNode): string {
  const { text } = comment;
  return typeof text === 'string' ? text : '';
}

/**
 * Computes the `.range` to hand `@eslint/plugin-kit`'s `Directive` as its
 * backing `node` (see {@link ShellSourceCode.getDisableDirectives}) so that
 * ESLint core's unused-directive `--fix` (issue #64, criterion 7) removes a
 * whole-line directive comment cleanly instead of leaving a stray
 * whitespace-only line.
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
 * Widening the reported range to also swallow **one** adjacent newline
 * turns that same forced single-space insertion into a harmless leading (or
 * trailing) space on a real line instead of a line of its own — shell
 * ignores leading whitespace before a command, so this has no effect on the
 * fixed script's behavior:
 * - If a newline immediately follows the comment (the common case: more
 *   script follows), widen forward to `[start, end + 1)` — the forced space
 *   becomes a leading space on the next line.
 * - Otherwise (the directive is the file's last line, no trailing newline)
 *   and a newline precedes the comment's line, widen backward to
 *   `[lineStart - 1, end)` — the forced space becomes a trailing space on
 *   the previous line.
 * - If neither newline exists (the directive is the file's only line),
 *   fall back to the bare range; there is no stray line to begin with.
 *
 * Only ever widens when the comment is genuinely alone on its source line
 * (nothing but leading whitespace precedes it — mvdan/sh's `#` comments
 * always run to end of line, so nothing but the line terminator can follow
 * it). A directive trailing real code on the same line (e.g.
 * `echo hi # eslint-disable-line sh/foo -- x`) keeps the bare range: the
 * existing "single space where the comment was, code stays on the line"
 * behavior is already correct there, and widening would eat into the
 * following line's content instead.
 */
function computeUnusedDirectiveFixRange(comment: ShNode, text: string): readonly [number, number] {
  const [start, end] = comment.range;
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const textBeforeOnLine = text.slice(lineStart, start);

  if (!/^[ \t]*$/u.test(textBeforeOnLine)) {
    return comment.range;
  }

  if (text[end] === '\n') {
    return [start, end + 1];
  }

  if (lineStart > 0) {
    return [lineStart - 1, end];
  }

  return comment.range;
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
 * Narrows an unknown field value to a normalized `ShNode` — used while
 * traversing (see `ShellSourceCode.traverse()` below) to tell an actual
 * child node apart from a scalar field (e.g. `Lit.value: string`) or
 * `undefined`.
 * Deliberately duck-typed (checks only `type`, matching
 * `ShellLanguage.nodeTypeKey`) rather than re-validating the full `ShNode`
 * shape — every value reachable through a `visitorKeys` field on a bridge
 * AST is either a normalized node or absent, by construction of
 * `sh-ast`'s `normalize()`.
 */
function isShNode(value: unknown): value is ShNode {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { type?: unknown }).type === 'string'
  );
}

/**
 * `ShellSourceCode` — the `SourceCode` object ESLint uses to work with a
 * parsed shell file. Extends `@eslint/plugin-kit`'s `TextSourceCodeBase`, which
 * already implements `getLoc`/`getRange`/`getText`/`lines` (both by reading
 * the normalized node's own `loc`/`range` fields — see
 * `sh-ast`'s "Normalized node shape"), `getLocFromIndex`, and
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
 * (bare `<prefix> <rule-config>`), sourced from `Comment` nodes gathered via
 * `sh-ast`'s structural `walk()` and parsed with
 * `@eslint/plugin-kit`'s `ConfigCommentParser` — the same building blocks
 * `@eslint/json`'s `JSONSourceCode` uses, generalized so the `<prefix>` is
 * configurable (default `"eslint"`; see `ShellLanguageOptions.directivePrefix`)
 * rather than hardcoded to `"eslint"`.
 *
 * Selector-class support (`matchesSelectorClass`, the six launch esquery
 * classes) is implemented on `ShellLanguage` — see `shell-language.ts` and
 * `selector-classes.ts`.
 *
 * @public
 */
export class ShellSourceCode extends TextSourceCodeBase<{
  LangOptions: ShellLanguageOptions;
  RootNode: ShFile;
  SyntaxElementWithLoc: ShNode;
  ConfigNode: ShNodes.ShCommentNode;
}> {
  /**
   * Parent-node lookup populated the first time `traverse()` runs. Keyed by
   * node identity (not by range or any other derived key) so it works even
   * for nodes whose range/loc coincide with another node's (e.g. a
   * single-child wrapper).
   */
  readonly #parents = new WeakMap<ShNode, ShNode>();

  /**
   * Cached traversal steps — the AST never mutates after `parse()` returns
   * it, so `traverse()` only needs to compute this once (mirroring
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
   * Every `Comment` node in the AST, gathered once (cached) via
   * `sh-ast`'s `walk()` — deliberately *not* derived from
   * `traverse()`/`visitorKeys` even though, verified against a real parse,
   * `comments` and `last` already appear in the generated `visitorKeys`
   * table (so `traverse()` does visit `Comment` nodes today too). `walk()`
   * discovers children structurally rather than through that table (see its
   * own doc comment: the hand-written table once missed a field and
   * silently under-walked), so comment collection keeps working even if a
   * future `visitorKeys` regeneration omits a comment-bearing field.
   */
  #comments: ShNodes.ShCommentNode[] | undefined;

  /**
   * Cached result of {@link ShellSourceCode.getInlineConfigNodes} — ESLint core calls it up
   * to twice per lint run (once directly when warning about disabled inline
   * config, once indirectly via `getDisableDirectives`/`applyInlineConfig`).
   */
  #inlineConfigNodes: ShNodes.ShCommentNode[] | undefined;

  constructor(options: { text: string; ast: ShFile; directivePrefix?: string }) {
    super(options);
    // Defensive default for direct construction outside the `ShellLanguage`
    // pipeline (e.g. unit tests) — `ShellLanguage.createSourceCode` always
    // supplies the already-normalized, defaulted value.
    this.#directivePrefix = options.directivePrefix ?? 'eslint';
    this.#directiveLabels = buildDirectiveLabels(this.#directivePrefix);
    this.#inlineConfigPattern = buildInlineConfigPattern(this.#directivePrefix);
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
   * Traverses the AST pre-order, yielding a `VisitNodeStep` on node enter
   * (`phase: 1`) and another on node exit (`phase: 2`) for every node —
   * exactly the two-phase shape `@eslint/json`/`@eslint/css` produce, which
   * is what lets rule listeners use `NodeType` and `NodeType:exit` esquery
   * selectors. Children are discovered via `sh-ast`'s generated,
   * frozen `visitorKeys` table (per node `type`) — **not** structurally
   * (contrast `sh-ast`'s own `walk()`, which deliberately walks
   * structurally so its correctness never depends on that table) — because
   * ESLint's traversal contract is defined in terms of a language's
   * declared `visitorKeys`, and this class's whole job is to honor that
   * contract for shell ASTs.
   */
  traverse(): Iterable<TraversalStep> {
    if (this.#steps) {
      return this.#steps.values();
    }

    const steps: VisitNodeStep[] = [];
    this.#steps = steps;

    const visit = (node: ShNode, parent: ShNode | undefined): void => {
      if (parent) {
        this.#parents.set(node, parent);
      }
      steps.push(new VisitNodeStep({ target: node, phase: 1, args: [node, parent] }));

      const keys = shellVisitorKeys[node.type] ?? [];
      for (const key of keys) {
        const value = node[key];
        if (Array.isArray(value)) {
          for (const child of value) {
            if (isShNode(child)) {
              visit(child, node);
            }
          }
        } else if (isShNode(value)) {
          visit(value, node);
        }
      }

      steps.push(new VisitNodeStep({ target: node, phase: 2, args: [node, parent] }));
    };

    visit(this.ast, undefined);

    return steps.values();
  }

  /**
   * Returns every `Comment` node in the AST, in source order, gathering them
   * (once, cached) via `sh-ast`'s structural `walk()` rather than
   * `traverse()` — see `#comments`'s doc comment for why.
   *
   * `walk()` discovers children in AST field/insertion order (e.g.
   * `Stmt.comments` before descending into `Stmt.cmd`'s own nested
   * comments), which is not guaranteed to match *source* order — a comment
   * trailing an early statement can be visited after a comment buried
   * inside a later command substitution's own sub-tree, depending on field
   * layout. `getDisableDirectives()`'s `disable`/`enable` ranges happen to
   * be safe regardless (ESLint core re-sorts directives by location
   * internally), but `applyInlineConfig()`'s "last inline-config comment
   * wins" semantics for a repeated whole-file rule config, and any external
   * caller of `getInlineConfigNodes()`, both depend on source order. Sorting
   * once here — rather than requiring every consumer to re-sort — is the
   * fix that's correct regardless of how `walk()` happens to traverse.
   */
  #getComments(): ShNodes.ShCommentNode[] {
    if (!this.#comments) {
      const comments: ShNodes.ShCommentNode[] = [];
      walk(this.ast, (node) => {
        if (node.type === 'Comment') {
          comments.push(node as unknown as ShNodes.ShCommentNode);
        }
      });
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
  getInlineConfigNodes(): ShNodes.ShCommentNode[] {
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
