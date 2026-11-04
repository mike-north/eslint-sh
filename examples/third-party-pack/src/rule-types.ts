/**
 * The types a pack's own rules are written against.
 *
 * `@eslint-sh/eslint-plugin` does not export a rule-definition type for shell rules, so a pack
 * states one itself from the public pieces: ESLint's `RuleDefinition` specialized to the plugin's
 * exported `ShellSourceCode`, `ShellNode` and `ShellLanguageOptions`. Keeping the specialization
 * in one module means every rule in the pack shares one spelling of "a shell rule".
 */
import type { RuleDefinition } from '@eslint/core';
import type { ShellLanguageOptions, ShellNode, ShellSourceCode } from '@eslint-sh/eslint-plugin';

/** Listener map a shell rule returns from `create()`; keys are node types or selectors. */
type PackVisitor = Record<
  string,
  ((node: ShellNode, parent: ShellNode | undefined) => void) | undefined
>;

/** A complete pack rule: an ordinary ESLint rule over the shell language's source code. */
export type PackRule<MessageIds extends string> = RuleDefinition<{
  LangOptions: ShellLanguageOptions;
  Code: ShellSourceCode;
  RuleOptions: [];
  Visitor: PackVisitor;
  Node: ShellNode;
  MessageIds: MessageIds;
  ExtRuleDocs: unknown;
}>;

/**
 * The language id every pack rule must declare. ESLint refuses to run a rule on a language its
 * `meta.languages` omits, so a pack rule that forgot it would fail only at lint time.
 */
export const SHELL_LANGUAGE_ID = 'sh/sh';
