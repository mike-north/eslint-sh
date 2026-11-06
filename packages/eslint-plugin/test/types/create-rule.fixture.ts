/**
 * Compile-time contract of the internal `createRule` factory, checked by
 * `../create-rule-types.test.ts`, which type-checks this file with the
 * TypeScript compiler and requires zero diagnostics.
 *
 * Every `@ts-expect-error` below marks a line that MUST fail to compile: if a
 * change to `createRule`'s types lets that line compile, TypeScript reports
 * the directive as unused (TS2578) and the test fails. Every unmarked line
 * MUST compile.
 *
 * This file is never executed.
 */
import type { RuleDefinition } from '@eslint/core';
import { createRule } from '../../src/rules/create-rule.js';
import type { BuiltInRuleDocs, BuiltInRuleMeta } from '../../src/rules/create-rule.js';
import type { ShellRuleContext, ShellRuleVisitor } from '../../src/rules/define-shell-rule.js';
import type { NormalizedShellLanguageOptions } from '../../src/language/shell-language-options.js';
import type { ShellSourceCode } from '../../src/language/shell-source-code.js';
import type { ShellNode } from '../../src/language/syntax-view.js';

// --- Criterion 1: the factory owns `meta.languages` and `meta.docs.url` -----

/** A well-formed definition compiles and is a registry-compatible rule module. @internal */
export const wellFormed: RuleDefinition = createRule({
  name: 'well-formed',
  meta: {
    type: 'problem',
    docs: { description: 'a well-formed rule' },
    schema: [],
    messages: { found: 'found' },
  },
  create: () => ({}),
});

/** Supplying a different `meta.languages` is a type error. @internal */
export const otherLanguage = createRule({
  name: 'other-language',
  meta: {
    schema: [],
    // @ts-expect-error -- meta.languages is owned by createRule; a non-shell language must not compile.
    languages: ['js/js'],
  },
  create: () => ({}),
});

/** Adding another language next to `sh/sh` is equally a type error. @internal */
export const extraLanguage = createRule({
  name: 'extra-language',
  meta: {
    schema: [],
    // @ts-expect-error -- meta.languages is owned by createRule; widening it must not compile.
    languages: ['sh/sh', 'js/js'],
  },
  create: () => ({}),
});

/** The deprecated singular `meta.language` cannot smuggle a language in either. @internal */
export const deprecatedLanguage = createRule({
  name: 'deprecated-language',
  meta: {
    schema: [],
    // @ts-expect-error -- meta.language is owned by createRule (via meta.languages).
    language: 'js/js',
  },
  create: () => ({}),
});

/** Authors do not hand-write the docs URL. @internal */
export const handWrittenUrl = createRule({
  name: 'hand-written-url',
  meta: {
    schema: [],
    docs: {
      description: 'tries to set its own url',
      // @ts-expect-error -- meta.docs.url is derived from the rule name by createRule.
      url: 'https://example.com/my-rule',
    },
  },
  create: () => ({}),
});

// --- Criterion 2: rules see shell-specific context and nodes, without casts --

/** Rules see shell-specific context and nodes. @internal */
export const typedContext = createRule<[], 'found'>({
  name: 'typed-context',
  meta: { schema: [], messages: { found: 'found' } },
  create(context) {
    // `context.sourceCode` is ShellSourceCode itself, not the generic SourceCode.
    const sourceCode: ShellSourceCode = context.sourceCode;
    return {
      CallExpr(node, parent) {
        const viewNode: ShellNode = node;
        const viewParent: ShellNode | undefined = parent;
        const kind: string = viewNode.type;
        const span: readonly [number, number] = viewNode.range;
        // Passing the annotated bindings to a call counts them as used; the call runs and its result is discarded.
        void Array.of<unknown>(sourceCode.getText(viewNode), viewParent, kind, span);
        context.report({ node, messageId: 'found' });
        // @ts-expect-error -- message ids are inferred from meta.messages; an unknown id must not compile.
        context.report({ node, messageId: 'not-a-message' });
      },
    };
  },
});

// --- Exact types of the shell rule vocabulary --------------------------------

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

/** `context.sourceCode` is exactly ShellSourceCode, not the generic SourceCode. */
const _contextSourceCodeIsShell: Equal<ShellRuleContext['sourceCode'], ShellSourceCode> = true;

/** `context.languageOptions` is the normalized options a rule receives, not the config input. */
const _contextLanguageOptionsAreNormalized: Equal<
  ShellRuleContext['languageOptions'],
  NormalizedShellLanguageOptions
> = true;

/** Listeners receive a ShellNode and its (possibly absent) parent. */
const _visitorReceivesShellNodes: Equal<
  Parameters<NonNullable<ShellRuleVisitor[string]>>,
  [node: ShellNode, parent: ShellNode | undefined]
> = true;

/** An author's `meta.languages` admits no value at all. */
const _metaLanguagesAdmitsNothing: Equal<BuiltInRuleMeta<[], string>['languages'], undefined> =
  true;

/** An author's `meta.docs.url` admits no value at all. */
const _docsUrlAdmitsNothing: Equal<BuiltInRuleDocs['url'], undefined> = true;
