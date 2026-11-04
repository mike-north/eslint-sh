/**
 * Narrow views over the plugin's lint-view nodes.
 *
 * `ShellNode` types every field beyond `type`, `range` and `loc` as `unknown`, so each rule that
 * reads a statement's command or a call's words would otherwise repeat the same casts. Keeping the
 * checks here means a rule states what it expects of a node once, and a node that does not match
 * is skipped instead of misread.
 */
import type { ShellNode } from '@eslint-sh/eslint-plugin';

/** Whether `value` is a lint-view node (an object carrying a string `type`). */
function isShellNode(value: unknown): value is ShellNode {
  return (
    typeof value === 'object' && value !== null && typeof (value as ShellNode).type === 'string'
  );
}

/**
 * A statement's command when it is a plain command invocation (`CallExpr`), else `null`.
 * Compound commands, pipelines, lists and function declarations are not invocations.
 */
export function invocationOf(statement: ShellNode): ShellNode | null {
  const { cmd } = statement;
  return isShellNode(cmd) && cmd.type === 'CallExpr' ? cmd : null;
}

/** The words of a `CallExpr`, command word first; empty for an assignment-only statement. */
export function wordsOf(call: ShellNode): readonly ShellNode[] {
  const { args } = call;
  return Array.isArray(args) ? args.filter(isShellNode) : [];
}

/** `value` as a lint-view node, or `null` when it is absent or not a node. */
export function nodeOf(value: unknown): ShellNode | null {
  return isShellNode(value) ? value : null;
}

/** `value` as a list of lint-view nodes; empty when it is absent or not a list. */
export function nodesOf(value: unknown): readonly ShellNode[] {
  return Array.isArray(value) ? value.filter(isShellNode) : [];
}
