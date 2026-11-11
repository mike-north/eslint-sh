/**
 * Compile-time contract of the public rule-authoring API, checked by
 * `../define-shell-rule-types.test.ts`, which type-checks this file with the
 * TypeScript compiler and requires zero diagnostics.
 *
 * Every `@ts-expect-error` below marks a line that MUST fail to compile: if a
 * type change lets that line compile, TypeScript reports the directive as
 * unused (TS2578) and the test fails. Every unmarked line MUST compile.
 *
 * Everything a rule author uses is imported from the package entry point, and
 * nothing from `@eslint/core`, so this also proves an author needs neither a
 * deep import nor a direct `@eslint/core` dependency to write a typed rule.
 * (`eslint` is imported only to check the result against ESLint's own plugin
 * type, the way a consumer's config would.)
 *
 * This file is never executed.
 */
import type { ESLint } from 'eslint';
import { defineShellRule, resolveDeclarationConvention } from '../../src/index.js';
import type {
  DeclarationConvention,
  ShellListener,
  ShellNodeField,
  ShellNodeOf,
  ShellTypedListeners,
  ShellLanguageOptions,
  ShellNode,
  ShellRule,
  ShellRuleContext,
  ShellRuleMeta,
  ShellRuleVisitor,
  ShellSourceCode,
} from '../../src/index.js';

/**
 * `true` only when `A` and `B` are the identical type, so the assertions below
 * fail on any widening or narrowing (for example, generic `SourceCode` in place
 * of `ShellSourceCode`). Mutual assignability is not enough: `any` is
 * assignable both ways to everything, so it would let a type that degraded to
 * `any` pass. Comparing two generic functions defers to TypeScript's internal
 * identity check, which tells `any` apart from every other type.
 */
type Equal<A, B> =
  // The check needs generic function types whose parameter appears only in the return type.
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- Generic function identity distinguishes any from other types.
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

// --- A rule written with the helper sees shell types without casts ----------

/** Message ids are inferred from `meta.messages`; the context is shell-typed. @internal */
export const inferred = defineShellRule({
  meta: { type: 'problem', schema: [], messages: { found: 'found {{name}}' } },
  create(context) {
    const sourceCode: ShellSourceCode = context.sourceCode;
    const languageOptions: ShellLanguageOptions = context.languageOptions;
    return {
      CallExpr(node, parent) {
        const viewNode: ShellNode = node;
        const viewParent: ShellNode | undefined = parent;
        // Passing the annotated bindings to a call counts them as used; the call runs and its result is discarded.
        void Array.of<unknown>(sourceCode.getText(viewNode), viewParent, languageOptions);
        context.report({ node, messageId: 'found', data: { name: 'x' } });
        // @ts-expect-error -- message ids are inferred from meta.messages; an unknown id must not compile.
        context.report({ node, messageId: 'not-a-message' });
      },
    };
  },
});

/** The inferred rule's message ids are exactly those in `meta.messages`. */
const _inferredMessageIds: Equal<typeof inferred, ShellRule<[], 'found'>> = true;

/** Options and message ids may be given explicitly; `context.options` follows them. @internal */
export const withOptions = defineShellRule<[{ max: number }?], 'tooMany'>({
  meta: {
    schema: [{ type: 'object', properties: { max: { type: 'number' } } }],
    messages: { tooMany: 'too many' },
  },
  create(context) {
    const max: number = context.options[0]?.max ?? 1;
    return {
      File(node) {
        if (context.sourceCode.getCommandInventory().commands.length > max) {
          context.report({ node, messageId: 'tooMany' });
        }
      },
    };
  },
});

/** `meta.docs.url` belongs to the author of a third-party rule. @internal */
export const withDocsUrl = defineShellRule({
  meta: { schema: [], docs: { description: 'x', url: 'https://example.invalid/x' } },
  create: () => ({}),
});

// --- The helper owns `meta.languages`: writing it does not compile ----------

/** A non-shell language is rejected. @internal */
export const otherLanguage = defineShellRule({
  meta: {
    schema: [],
    // @ts-expect-error -- meta.languages is owned by defineShellRule; a non-shell language must not compile.
    languages: ['js/js'],
  },
  create: () => ({}),
});

/** Widening `sh/sh` with another language is rejected. @internal */
export const extraLanguage = defineShellRule({
  meta: {
    schema: [],
    // @ts-expect-error -- meta.languages is owned by defineShellRule; widening it must not compile.
    languages: ['sh/sh', 'js/js'],
  },
  create: () => ({}),
});

/** The deprecated singular `meta.language` cannot smuggle a language in either. @internal */
export const deprecatedLanguage = defineShellRule({
  meta: {
    schema: [],
    // @ts-expect-error -- meta.language is owned by defineShellRule (via meta.languages).
    language: 'js/js',
  },
  create: () => ({}),
});

/** An author's `meta.languages` admits no value at all. */
const _metaLanguagesAdmitsNothing: Equal<ShellRuleMeta['languages'], undefined> = true;

// --- A `ShellRule` always declares `meta.languages: ["sh/sh"]` --------------

/** The helper's result declares exactly `["sh/sh"]`. */
const _resultDeclaresShell: Equal<(typeof inferred)['meta']['languages'], ['sh/sh']> = true;

/** A hand-written rule that omits `meta.languages` is not a ShellRule. @internal */
export const missingLanguages: ShellRule = {
  // @ts-expect-error -- a ShellRule must declare meta.languages; omitting it must not compile.
  meta: { schema: [] },
  create: () => ({}),
};

/** A hand-written rule that declares another language is not a ShellRule. @internal */
export const wrongLanguages: ShellRule = {
  // @ts-expect-error -- a ShellRule declares exactly ["sh/sh"]; another language must not compile.
  meta: { schema: [], languages: ['js/js'] },
  create: () => ({}),
};

/** A ShellRule goes in a plugin's `rules` like any other ESLint rule. @internal */
export const pack = {
  rules: { inferred, withOptions, withDocsUrl },
} satisfies ESLint.Plugin;

// --- Exact types of the rule vocabulary --------------------------------------

/** `context.sourceCode` is exactly ShellSourceCode, not the generic SourceCode. */
const _contextSourceCodeIsShell: Equal<ShellRuleContext['sourceCode'], ShellSourceCode> = true;

/** Listeners receive a ShellNode and its (possibly absent) parent. */
const _visitorReceivesShellNodes: Equal<
  Parameters<NonNullable<ShellRuleVisitor[string]>>,
  [node: ShellNode, parent: ShellNode | undefined]
> = true;

// --- `resolveDeclarationConvention` takes a rule's own context ---------------

/** A third consumer of the bound convention, written with public API only. @internal */
export const conventionConsumer = defineShellRule({
  meta: { schema: [], messages: { none: 'declares nothing' } },
  create(context) {
    const convention = resolveDeclarationConvention(context);
    const resolved: DeclarationConvention | null = convention;
    if (resolved === null) return {};
    return {
      File(node) {
        if (resolved.declaredCommands(context.sourceCode, context).length === 0) {
          context.report({ node, messageId: 'none' });
        }
      },
    };
  },
});

/** The resolver reads a rule context, not arbitrary values. @internal */
export function resolveFromWrongValue(): DeclarationConvention | null {
  // @ts-expect-error -- resolveDeclarationConvention requires shared settings.
  return resolveDeclarationConvention({});
}

/**
 * Issue #260: the listener type and the field type public types are built from
 * are nameable from the entry point, so a helper shared by several rules can be
 * written with named imports.
 * @internal
 */
export function onCommand(
  report: (n: ShellNodeOf<'CallExpr'>) => void,
): ShellListener<ShellNodeOf<'CallExpr'>> {
  return (node) => {
    report(node);
  };
}

/** A helper's listener slots straight into a visitor key. @internal */
export const sharedVisitor: ShellRuleVisitor = { CallExpr: onCommand((n) => n.args) };

/** The default node type is the whole `ShellNode` union, as for selector keys. @internal */
export const wildcardListener: ShellListener = (node: ShellNode) => {
  node.type.length.toString();
};

/** The typed-key half of a visitor is nameable and assignable to a visitor. @internal */
export const typedOnly: ShellTypedListeners = {
  'Word:exit': (node) => {
    node.parts.length.toString();
  },
};
/** Verifies the named public helper type contract. @internal */
export const asVisitor: ShellRuleVisitor = typedOnly;

/** A node field's type is nameable: `Stmt.cmd` is optional, so `undefined` is allowed. @internal */
export const stmtCmd: ShellNodeField<ShellNodeOf<'Stmt'>['cmd']> | undefined = undefined;

// --- context.languageOptions is the normalized shape rules receive ----------

/** `dialect` and `directivePrefix` are always set, so no fallback is needed. @internal */
export const normalizedLanguageOptions = defineShellRule({
  meta: { schema: [], messages: { m: 'm' } },
  create(context) {
    const dialect: 'bash' | 'posix' | 'mksh' | 'bats' | 'zsh' = context.languageOptions.dialect;
    const prefix: string = context.languageOptions.directivePrefix;
    return {
      Program() {
        context.sourceCode.text.concat(dialect, prefix);
      },
    };
  },
});
