/**
 * The single authoring boundary for this plugin's built-in rules.
 *
 * Every built-in rule is created through {@link createRule}, which owns the
 * metadata that must be identical across all of them rather than trusting each
 * rule module to repeat it:
 *
 * - `meta.languages` is always exactly `["sh/sh"]`. ESLint (≥ 10.2) refuses
 *   to apply a rule to a language its `meta.languages` does not list, so this
 *   is what turns "a shell rule was configured on a JavaScript file" into a
 *   clear configuration error instead of a crash inside a visitor. Authors
 *   cannot supply their own value: the definition type forbids the field.
 * - `meta.docs.url` is derived from the rule name and always points at the
 *   rule's committed docs page, so the link a user follows from a lint report
 *   can never be hand-mistyped or left stale after a rename.
 *
 * It also fixes the types a rule sees: `context.sourceCode` is
 * {@link ShellSourceCode} (so shell-specific helpers are reachable without a
 * cast) and visitors receive {@link ShellNode} lint-view nodes — `type`
 * discriminators, lowercase field names, UTF-16 `range`/`loc` — never the
 * faithful `sh-ast` records the view is built from.
 *
 * This module is deliberately internal (not re-exported from the package
 * entry point): it encodes conventions for rules shipped in this package.
 * Consumers writing their own rules use the public `ShellSourceCode` /
 * `ShellNode` types directly.
 */
import type { RuleContext, RuleDefinition, RulesMeta, RulesMetaDocs } from '@eslint/core';
import type { ShellLanguageOptions } from '../language/shell-language-options.js';
import type { ShellSourceCode } from '../language/shell-source-code.js';
import type { ShellNode } from '../language/syntax-view.js';

/**
 * The `"<plugin namespace>/<language key>"` identifier this plugin's language
 * is selected by in a flat config (`language: "sh/sh"`), and therefore the only
 * entry every built-in rule's `meta.languages` may contain.
 *
 * @internal
 */
const SHELL_LANGUAGE_ID = 'sh/sh';

/**
 * Where this package's shipped docs live in the source repository: the
 * committed `packages/eslint-plugin/docs/` directory.
 */
const PACKAGE_DOCS_BASE_URL =
  'https://github.com/mike-north/eslint-sh/blob/main/packages/eslint-plugin/docs/';

/**
 * Where built-in rule docs pages live in the source repository. A rule named
 * `foo` is documented at `<this>/foo.md`, i.e. the committed file
 * `packages/eslint-plugin/docs/rules/foo.md`.
 */
const RULE_DOCS_BASE_URL = `${PACKAGE_DOCS_BASE_URL}rules/`;

/**
 * The canonical documentation URL for the built-in rule `name`. This is the
 * single place the URL scheme is spelled; the factory uses it to fill
 * `meta.docs.url`, and the docs-page tests use it to check each registered
 * rule points at its own committed page.
 *
 * @internal
 */
export function ruleDocsUrl(name: string): string {
  return `${RULE_DOCS_BASE_URL}${name}.md`;
}

/**
 * The documentation URL for `page`, a path relative to this package's `docs/`
 * directory (`wrapper-rules.md` is the committed file
 * `packages/eslint-plugin/docs/wrapper-rules.md`). Used for rules that are not
 * in the registry, which have no `docs/rules/<name>.md` page of their own.
 */
function packageDocsUrl(page: string): string {
  return `${PACKAGE_DOCS_BASE_URL}${page}`;
}

/**
 * Listener map a shell rule returns from `create()`. Keys are node types or
 * esquery selectors written against the lint view's spelling (for example
 * `CallExpr[args.0.parts.0.value='jq']`), optionally suffixed with `:exit`.
 * ESLint calls each listener with the matched node and its parent (the parent
 * is `undefined` for the root `File`).
 *
 * @internal
 */
export type ShellRuleVisitor = Record<
  string,
  ((node: ShellNode, parent: ShellNode | undefined) => void) | undefined
>;

/**
 * The `context` a shell rule's `create()` receives: ESLint's `RuleContext`
 * specialized to this language, so `context.sourceCode` is
 * {@link ShellSourceCode}, `context.languageOptions` is
 * {@link ShellLanguageOptions}, and report descriptors take {@link ShellNode}s.
 *
 * @internal
 */
export type ShellRuleContext<
  RuleOptions extends unknown[] = [],
  MessageIds extends string = string,
> = RuleContext<{
  LangOptions: ShellLanguageOptions;
  Code: ShellSourceCode;
  RuleOptions: RuleOptions;
  Node: ShellNode;
  MessageIds: MessageIds;
}>;

/**
 * A complete shell rule module, as produced by {@link createRule} and listed in
 * the rule registry. It is an ordinary ESLint `RuleDefinition`, specialized to
 * the shell language's source code, nodes, and visitor shape.
 *
 * @internal
 */
export type ShellRuleDefinition<
  RuleOptions extends unknown[] = [],
  MessageIds extends string = string,
> = RuleDefinition<{
  LangOptions: ShellLanguageOptions;
  Code: ShellSourceCode;
  RuleOptions: RuleOptions;
  Visitor: ShellRuleVisitor;
  Node: ShellNode;
  MessageIds: MessageIds;
  ExtRuleDocs: unknown;
}>;

/**
 * The `meta.docs` an author writes: everything ESLint accepts except `url`,
 * which the factory derives from the rule name. Typed `never` so supplying a
 * URL by hand is a compile error rather than a silently-overwritten value.
 *
 * @internal
 */
export type ShellRuleDocsInput = Omit<RulesMetaDocs, 'url'> & { readonly url?: never };

/**
 * The `meta` an author writes: everything ESLint accepts except the fields the
 * factory owns. `languages` (and its deprecated singular predecessor
 * `language`) are typed `never`, so any author-supplied value — in particular
 * one naming a language other than `sh/sh` — is a compile error.
 *
 * @internal
 */
export type ShellRuleMetaInput<RuleOptions extends unknown[], MessageIds extends string> = Omit<
  RulesMeta<MessageIds, RuleOptions>,
  'languages' | 'language' | 'docs'
> & {
  readonly languages?: never;
  readonly language?: never;
  readonly docs?: ShellRuleDocsInput;
};

/**
 * What an author hands to {@link createRule}: the rule's registry name (used
 * to derive its docs URL), its author-owned metadata, and its `create()`.
 *
 * @internal
 */
export interface ShellRuleSpec<RuleOptions extends unknown[], MessageIds extends string> {
  /**
   * The rule's name without the plugin namespace (`require-shebang`, not
   * `sh/require-shebang`). For a built-in rule it must equal the rule's key in
   * the registry and the basename of its docs page.
   */
  readonly name: string;
  /**
   * The page documenting a rule that is not in the registry, as a path
   * relative to this package's `docs/` directory. A rule made by one of this
   * package's public factories (for example `createWrapperRule`) has no
   * `docs/rules/<name>.md` page; it links to its factory's page instead. Omit
   * it for a built-in rule, whose page is always `docs/rules/<name>.md`.
   */
  readonly docsPage?: string;
  readonly meta: ShellRuleMetaInput<RuleOptions, MessageIds>;
  /** Builds the rule's listeners for one file; receives the shell-typed context. */
  readonly create: (context: ShellRuleContext<RuleOptions, MessageIds>) => ShellRuleVisitor;
}

/**
 * Builds a built-in shell rule from its spec, filling in the metadata every
 * built-in rule must share: `meta.languages` is set to exactly `["sh/sh"]`
 * and `meta.docs.url` to the rule's docs page ({@link ruleDocsUrl}, or
 * {@link packageDocsUrl} for a spec with a `docsPage`). The factory-owned
 * fields are written last, so even an untyped caller cannot override them.
 *
 * @internal
 */
export function createRule<RuleOptions extends unknown[] = [], MessageIds extends string = string>(
  spec: ShellRuleSpec<RuleOptions, MessageIds>,
): ShellRuleDefinition<RuleOptions, MessageIds> {
  const { name, docsPage, meta, create } = spec;
  const url = docsPage === undefined ? ruleDocsUrl(name) : packageDocsUrl(docsPage);
  return {
    meta: {
      ...meta,
      docs: { ...meta.docs, url },
      languages: [SHELL_LANGUAGE_ID],
    },
    create,
  };
}
