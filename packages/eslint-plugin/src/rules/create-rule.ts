/**
 * The factory for this plugin's built-in rules: the public
 * {@link defineShellRule} plus the one piece of metadata that only built-in
 * rules share.
 *
 * `meta.docs.url` is derived from the rule name and always points at the
 * rule's committed docs page, so the link a user follows from a lint report
 * can never be hand-mistyped or left stale after a rename. Everything else —
 * `meta.languages: ["sh/sh"]` and the shell-typed context, nodes and visitor —
 * comes from `defineShellRule`, so built-in and third-party rules share one
 * implementation of that guarantee.
 *
 * This module is internal (not re-exported from the package entry point): the
 * docs URL scheme is this repository's. Rule packs use `defineShellRule` and
 * write their own `meta.docs.url`.
 */
import type { RulesMetaDocs } from '@eslint/core';
import { defineShellRule } from './define-shell-rule.js';
import type {
  ShellRule,
  ShellRuleContext,
  ShellRuleMeta,
  ShellRuleVisitor,
} from './define-shell-rule.js';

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
 *
 * @internal
 */
export function packageDocsUrl(page: string): string {
  return `${PACKAGE_DOCS_BASE_URL}${page}`;
}

/**
 * The `meta.docs` an author writes: everything ESLint accepts except `url`,
 * which the factory derives from the rule name. Typed `never` so supplying a
 * URL by hand is a compile error rather than a silently-overwritten value.
 *
 * @internal
 */
export type BuiltInRuleDocs = Omit<RulesMetaDocs, 'url'> & { readonly url?: never };

/**
 * The `meta` a built-in rule writes: {@link ShellRuleMeta} (so the language
 * fields are already forbidden), with `docs` narrowed to
 * {@link BuiltInRuleDocs} because the factory derives `docs.url`.
 *
 * @internal
 */
export type BuiltInRuleMeta<RuleOptions extends unknown[], MessageIds extends string> = Omit<
  ShellRuleMeta<RuleOptions, MessageIds>,
  'docs'
> & {
  readonly docs?: BuiltInRuleDocs;
};

/**
 * What an author hands to {@link createRule}: the rule's registry name (used
 * to derive its docs URL), its author-owned metadata, and its `create()`.
 *
 * @internal
 */
export interface BuiltInRuleSpec<RuleOptions extends unknown[], MessageIds extends string> {
  /**
   * The rule's name without the plugin namespace (`require-shebang`, not
   * `sh/require-shebang`). For a built-in rule it must equal the rule's key in
   * the registry and the basename of its docs page.
   */
  readonly name: string;
  /**
   * The docs URL of a rule that is not in the registry. A rule made by one of
   * this package's public factories (for example `createWrapperRule`) has no
   * `docs/rules/<name>.md` page: it links its factory's page
   * ({@link packageDocsUrl}), or the page its rule pack supplies. Omit it for
   * a built-in rule, whose page is always `docs/rules/<name>.md`.
   */
  readonly docsUrl?: string;
  readonly meta: BuiltInRuleMeta<RuleOptions, MessageIds>;
  /** Builds the rule's listeners for one file; receives the shell-typed context. */
  readonly create: (context: ShellRuleContext<RuleOptions, MessageIds>) => ShellRuleVisitor;
}

/**
 * Builds a built-in shell rule from its spec with {@link defineShellRule},
 * after setting `meta.docs.url` to the rule's docs page ({@link ruleDocsUrl},
 * or the spec's `docsUrl` for a rule outside the registry). The URL is
 * written after the author's `docs`, so even an untyped caller cannot
 * override it; `defineShellRule` does the same for `meta.languages`.
 *
 * @internal
 */
export function createRule<RuleOptions extends unknown[] = [], MessageIds extends string = string>(
  spec: BuiltInRuleSpec<RuleOptions, MessageIds>,
): ShellRule<RuleOptions, MessageIds> {
  const { name, docsUrl, meta, create } = spec;
  const url = docsUrl ?? ruleDocsUrl(name);
  return defineShellRule<RuleOptions, MessageIds>({
    meta: { ...meta, docs: { ...meta.docs, url } },
    create,
  });
}
