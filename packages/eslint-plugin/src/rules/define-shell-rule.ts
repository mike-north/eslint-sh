/**
 * The public rule-authoring helper: the one place a shell rule, built-in or
 * third-party, gets its `meta.languages` and its shell-specific types.
 *
 * ESLint (≥ 10.2) refuses to run a rule on a language its `meta.languages`
 * does not list, which turns "a shell rule was enabled for a JavaScript file"
 * (usually a config entry missing `language: 'sh/sh'`) into a configuration
 * error naming the rule. A rule that omits `meta.languages` fails open: ESLint
 * applies it everywhere and the user sees a misleading JavaScript `Parsing
 * error` instead. {@link defineShellRule} therefore owns the field, so no rule
 * built with it can omit or mistype it, and the types forbid an author from
 * writing it at all.
 *
 * It also fixes the types a rule sees, so authors need no `@eslint/core`
 * import of their own: `context.sourceCode` is {@link ShellSourceCode} and
 * visitors receive {@link ShellNode} lint-view nodes — `type` discriminators,
 * lowercase field names, UTF-16 `range`/`loc` — never the faithful `sh-ast`
 * records the view is built from.
 *
 * The plugin's own built-in rules are built through this same helper (via the
 * internal `createRule`, which only adds their docs URLs), so the guarantee a
 * third-party rule gets is the one the built-in rules are tested against.
 */
import type { RuleContext, RuleDefinition, RulesMeta } from '@eslint/core';
import type { NormalizedShellLanguageOptions } from '../language/shell-language-options.js';
import type { ShellSourceCode } from '../language/shell-source-code.js';
import type { ShellNode, ShellNodeOf, ShellNodeType } from '../language/syntax-view.js';

/**
 * The `"<plugin namespace>/<language key>"` identifier this plugin's language
 * is selected by in a flat config (`language: "sh/sh"`), and therefore the
 * only entry a shell rule's `meta.languages` holds. ESLint also accepts the
 * plugin's `meta.namespace` as the plugin part, so the value still matches
 * when a consumer registers the plugin under another key.
 */
const SHELL_LANGUAGE_ID = 'sh/sh';

/**
 * A listener for a node of type `Node`. It is declared with method syntax on
 * purpose: method parameters are checked bivariantly, which lets a listener
 * for one node type sit alongside the union-typed listener every other
 * selector key gets (see {@link ShellRuleVisitor}) without a type error.
 *
 * Exported so a helper that builds listeners for several rules can name the
 * type it returns; `node` is the matched node and `parent` its parent
 * (`undefined` for the root `File`).
 *
 * @public
 */
export type ShellListener<Node extends ShellNode = ShellNode> = {
  listener(node: Node, parent: ShellNode | undefined): void;
}['listener'];

/**
 * The listeners whose key names one node type, or that node type with the
 * `:exit` suffix, each receiving exactly that node type. The key is
 * unambiguous in both forms (`CallExpr`, `CallExpr:exit`), so a listener
 * needs no `node.type` guard. Wildcard (`*`, `*:exit`) and attribute or
 * class selectors name no single type and fall under the index signature.
 *
 * Exported because {@link ShellRuleVisitor} extends it.
 *
 * @public
 */
export type ShellTypedListeners = {
  [Type in ShellNodeType as Type | `${Type}:exit`]?: ShellListener<ShellNodeOf<Type>>;
};

/* An interface, not a `Record`: it must extend the typed listeners above so those keys keep their own node types. */
/* eslint-disable @typescript-eslint/consistent-indexed-object-style -- An interface preserves the node-specific listener keys inherited from ShellTypedListeners. */
/**
 * The listener map a shell rule's `create()` returns. Keys are node types or
 * esquery selectors written against the lint view's spelling (for example
 * `CallExpr[args.0.parts.0.value='jq']` or the `:command` selector class),
 * optionally suffixed with `:exit`. ESLint calls each listener with the
 * matched node and its parent (the parent is `undefined` for the root
 * `File`).
 *
 * A key that is exactly a node type, with or without `:exit` (`CallExpr`,
 * `Word:exit`), types its listener's node as that node type, so
 * `CallExpr(node) { node.args }` reads `args` with no `type` check. Any other
 * selector string (`*`, `CallExpr[…]`, `:command`, `Stmt > CallExpr`) matches
 * nodes of more than one type, or of one type the key does not state, so its
 * listener receives the whole {@link ShellNode} union: narrow it on `type`.
 *
 * @public
 */
export interface ShellRuleVisitor extends ShellTypedListeners {
  [selector: string]: ShellListener | undefined;
}
/* eslint-enable @typescript-eslint/consistent-indexed-object-style */

/**
 * The `context` a shell rule's `create()` receives: ESLint's rule context
 * specialized to the shell language, so `context.sourceCode` is
 * {@link ShellSourceCode}, `context.languageOptions` is
 * {@link NormalizedShellLanguageOptions}, `context.options` is `RuleOptions`,
 * and `context.report` takes {@link ShellNode}s and only the `MessageIds` the
 * rule declares. Name it when a helper outside `create()` needs the context.
 *
 * `context.languageOptions` is the object `ShellLanguage.normalizeLanguageOptions`
 * returned, not the user's config input, so `dialect` is always set (`"bash"`
 * by default) and needs no fallback. `context.sourceCode.dialect` carries that
 * same normalized value; read whichever is closer to hand.
 *
 * @public
 */
export type ShellRuleContext<
  RuleOptions extends unknown[] = [],
  MessageIds extends string = string,
> = RuleContext<{
  LangOptions: NormalizedShellLanguageOptions;
  Code: ShellSourceCode;
  RuleOptions: RuleOptions;
  Node: ShellNode;
  MessageIds: MessageIds;
}>;

/**
 * The `meta` a rule author writes: every field ESLint's rule `meta` accepts
 * (`type`, `docs`, `schema`, `messages`, `fixable`, `defaultOptions`, …)
 * except the language fields, which {@link defineShellRule} owns. `languages`
 * and its deprecated singular predecessor `language` are typed `never`, so
 * writing either — in particular a language other than `sh/sh` — is a
 * compile error rather than a value the helper silently replaces.
 *
 * @public
 */
export type ShellRuleMeta<
  RuleOptions extends unknown[] = [],
  MessageIds extends string = string,
> = Omit<RulesMeta<MessageIds, RuleOptions>, 'languages' | 'language'> & {
  readonly languages?: never;
  readonly language?: never;
};

/**
 * What a rule author hands to {@link defineShellRule}: the rule's `meta` and
 * its `create()`, exactly as in any ESLint rule, minus `meta.languages`. It is
 * the rule before the helper finishes it; {@link ShellRule} is the finished
 * rule (ESLint's `RuleDefinition`), so the input is named a spec, not a
 * definition.
 *
 * @public
 */
export interface ShellRuleSpec<
  RuleOptions extends unknown[] = [],
  MessageIds extends string = string,
> {
  /** The rule's metadata; see {@link ShellRuleMeta}. */
  readonly meta: ShellRuleMeta<RuleOptions, MessageIds>;
  /** Builds the rule's listeners for one file from the shell-typed context. */
  readonly create: (context: ShellRuleContext<RuleOptions, MessageIds>) => ShellRuleVisitor;
}

/**
 * A finished shell rule, as {@link defineShellRule} returns it: an ordinary
 * ESLint rule definition (it goes in a plugin's `rules` like any other)
 * specialized to the shell language, whose `meta.languages` is always exactly
 * `["sh/sh"]`. The `meta.languages` requirement is part of the type, so a
 * hand-written object that omits it, or names another language, is not a
 * `ShellRule`.
 *
 * @public
 */
export type ShellRule<
  RuleOptions extends unknown[] = [],
  MessageIds extends string = string,
> = Omit<
  RuleDefinition<{
    LangOptions: NormalizedShellLanguageOptions;
    Code: ShellSourceCode;
    RuleOptions: RuleOptions;
    Visitor: ShellRuleVisitor;
    Node: ShellNode;
    MessageIds: MessageIds;
    ExtRuleDocs: unknown;
  }>,
  'meta'
> & {
  // `meta` and its `languages` are replaced, not intersected with ESLint's
  // optional `string[]`, so the field's type is exactly `['sh/sh']`.
  readonly meta: Omit<RulesMeta<MessageIds, RuleOptions>, 'languages'> & {
    languages: ['sh/sh'];
  };
};

/**
 * Builds a shell rule from its spec, setting `meta.languages` to
 * exactly `["sh/sh"]` so ESLint refuses to run the rule on any other language.
 * Everything else in `meta`, and `create`, is kept as written; message ids
 * and option types are inferred from `meta` or may be given explicitly
 * (`defineShellRule<[], 'found'>(…)`).
 *
 * The language fields are written last, so a JavaScript caller that bypasses
 * the types and supplies its own `languages` or `language` still gets
 * exactly `["sh/sh"]` (and no `language`). A JavaScript caller that omits
 * `meta`, which ESLint allows for a rule, is treated as having written
 * `meta: {}`.
 *
 * @example
 * ```ts
 * import { defineShellRule } from '@eslint-sh/eslint-plugin';
 *
 * export const noEval = defineShellRule({
 *   meta: { type: 'problem', schema: [], messages: { evalUsed: 'Avoid eval.' } },
 *   create(context) {
 *     return {
 *       CallExpr(node) {
 *         if (context.sourceCode.getCommandName(node) === 'eval') {
 *           context.report({ node, messageId: 'evalUsed' });
 *         }
 *       },
 *     };
 *   },
 * });
 * ```
 *
 * @public
 */
export function defineShellRule<
  RuleOptions extends unknown[] = [],
  MessageIds extends string = string,
>(spec: ShellRuleSpec<RuleOptions, MessageIds>): ShellRule<RuleOptions, MessageIds> {
  // The type requires `meta`, but ESLint accepts a rule without one, so an
  // untyped (JavaScript) caller's missing `meta` is read as empty rather than
  // crashing. The types cannot see that caller, hence the suppression.
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- Untyped JavaScript callers may omit the required metadata.
  const meta: ShellRuleMeta<RuleOptions, MessageIds> = spec.meta ?? {};
  // Drop the deprecated singular key an untyped caller may have supplied, so
  // the only language declaration ESLint sees is the one set here.
  const { language: _language, ...authorMeta } = meta;
  const { create } = spec;
  return {
    meta: { ...authorMeta, languages: [SHELL_LANGUAGE_ID] },
    create,
  };
}
