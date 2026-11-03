/**
 * `sh/no-unchecked-cd`: a directory change whose failure nothing observes.
 *
 * When `cd` fails, the script keeps running in the directory it was already
 * in, and every relative path after it silently means something else; the
 * classic result is `cd "$build" && rm -rf *` written without the `&&`. The
 * same holds for `pushd` and `popd`, which change the directory (and the
 * directory stack) and fail the same way.
 *
 * A directory-changing command is **checked** when its exit status decides
 * what runs next:
 *
 * - it is the left side of `&&` or `||` (`cd x || exit`, `cd x && make`);
 * - it is the last command of an `if`, `elif`, `while` or `until` condition;
 * - it is the right side of a list, or the last command of a `{ …; }` group
 *   or `( … )` subshell, whose own status is checked in one of these ways
 *   (`a && cd x || exit`, `{ cd x; } || exit`).
 *
 * Everything else is reported, including `cd` inside a subshell
 * (`( cd x; make )`): a subshell keeps the script's directory intact but does
 * not make the commands after a failed `cd` safe. A negated `! cd x` is only as
 * checked as the position it sits in. Function bodies, loop bodies, `case`
 * arms, pipelines and background jobs never check on their own.
 *
 * A file whose prologue enables `errexit` (the same reading `require-strict-mode`
 * uses, via `prologueEnabledOptions`) aborts on a failed `cd` by itself, so the
 * rule stays quiet there unless `ignoreWhenErrexit` is `false`.
 *
 * The command is recognized as the effective command after transparent
 * wrappers, so `builtin cd x` and `command cd x` are read as `cd`.
 *
 * The suggestion appends ` || exit` to the statement. It is offered only for a
 * plain statement in a command list: not when the `cd` is already part of an
 * `&&`/`||`/pipeline (appending would change what the rest of the list does),
 * negated, in the background, or carrying a here-document (the text after the
 * statement is the document body, not shell code).
 */
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-ast/analyze';
import type { WrapperSpec } from 'sh-ast/analyze';
import type { ShellNode } from '../language/syntax-view.js';
import { createRule } from './create-rule.js';
import { prologueEnabledOptions } from './require-strict-mode.js';
import { BUILTIN_WRAPPER } from './transparent-wrappers.js';

/** The rule's single options object. @internal */
export interface NoUncheckedCdOptions {
  /**
   * When `true` (the default), a file whose prologue enables `errexit` is not
   * checked: the shell already stops at a failed `cd`.
   */
  readonly ignoreWhenErrexit?: boolean;
}

/** Message ids this rule reports with. @internal */
export type NoUncheckedCdMessageId = 'uncheckedCd' | 'appendExit';

/** The commands that change the working directory and can fail doing so. */
const DIRECTORY_COMMANDS: ReadonlySet<string> = new Set(['cd', 'pushd', 'popd']);

/** `BinaryCmd.op` values for `&&` and `||`; the list operators that test a status. */
const AND_OP = 11;
const OR_OP = 12;

/** Wrappers followed to find the command that actually runs (`builtin cd`). */
const TRANSPARENT_WRAPPERS: readonly WrapperSpec[] = [
  ...DEFAULT_TRANSPARENT_WRAPPERS,
  BUILTIN_WRAPPER,
];

/** The statements of a node's list-valued field, or `[]` when it is absent. */
function statementsOf(node: ShellNode, key: string): readonly ShellNode[] {
  const value: unknown = node[key];
  return Array.isArray(value) ? (value as readonly ShellNode[]) : [];
}

/**
 * Whether the exit status of `stmt` is observed by the construct around it.
 * Walks outward through the constructs that pass a status along unchanged
 * (a list's right side, the last command of a group or subshell) and stops at
 * the first one that tests it or discards it.
 */
function isStatusChecked(
  stmt: ShellNode,
  parentOf: (node: ShellNode) => ShellNode | undefined,
): boolean {
  if (stmt.background === true) return false;
  const parent = parentOf(stmt);
  if (parent === undefined) return false;

  if (parent.type === 'BinaryCmd') {
    if (parent.x === stmt) return parent.op === AND_OP || parent.op === OR_OP;
    // The right side's status is the whole list's status.
    const listStmt = parentOf(parent);
    return listStmt !== undefined && isStatusChecked(listStmt, parentOf);
  }

  if (parent.type === 'IfClause' || parent.type === 'WhileClause') {
    return statementsOf(parent, 'cond').at(-1) === stmt;
  }

  if (parent.type === 'Block' || parent.type === 'Subshell') {
    if (statementsOf(parent, 'stmts').at(-1) !== stmt) return false;
    const groupStmt = parentOf(parent);
    return groupStmt !== undefined && isStatusChecked(groupStmt, parentOf);
  }

  return false;
}

/**
 * The index just past the command and its redirections, excluding the
 * statement's trailing separator (`;`, `&`), which `Stmt.range` includes.
 */
function commandEnd(stmt: ShellNode): number {
  const parts = [stmt.cmd as ShellNode, ...(stmt.redirs as readonly ShellNode[])];
  return Math.max(...parts.map((part) => part.range[1]));
}

/** Built-in rule `sh/no-unchecked-cd`. @internal */
export const noUncheckedCd = createRule<[NoUncheckedCdOptions], NoUncheckedCdMessageId>({
  name: 'no-unchecked-cd',
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'require the failure of `cd`, `pushd` and `popd` to be checked, unless the file runs with `set -e`',
    },
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { ignoreWhenErrexit: { type: 'boolean' } },
        additionalProperties: false,
      },
    ],
    defaultOptions: [{ ignoreWhenErrexit: true }],
    messages: {
      uncheckedCd:
        'If `{{command}}` fails the script keeps running in the wrong directory. Check it, for example `{{command}} … || exit`.',
      appendExit: 'Append ` || exit` so the script stops if `{{command}}` fails.',
    },
  },
  create(context) {
    const [options] = context.options;
    const { sourceCode } = context;
    let errexitInForce = false;

    return {
      File(node) {
        errexitInForce =
          options.ignoreWhenErrexit !== false &&
          prologueEnabledOptions(node, sourceCode).has('errexit');
      },
      CallExpr(node) {
        if (errexitInForce) return;
        const invoked = sourceCode.resolveInvokedCommand(node, {
          transparentWrappers: TRANSPARENT_WRAPPERS,
        });
        if (invoked?.effective.static !== true || !DIRECTORY_COMMANDS.has(invoked.effective.text)) {
          return;
        }
        const command = invoked.effective.text;

        const stmt = sourceCode.getParent(node);
        if (stmt?.type !== 'Stmt') return;
        const parentOf = (n: ShellNode) => sourceCode.getParent(n);
        if (isStatusChecked(stmt, parentOf)) return;

        const container = parentOf(stmt);
        const hasHeredoc = (stmt.redirs as readonly ShellNode[]).some((r) => r.hdoc != null);
        const canAppend =
          stmt.background !== true &&
          stmt.negated !== true &&
          !hasHeredoc &&
          container?.type !== 'BinaryCmd';

        context.report({
          node,
          messageId: 'uncheckedCd',
          data: { command },
          suggest: canAppend
            ? [
                {
                  messageId: 'appendExit',
                  data: { command },
                  fix: (fixer) => fixer.insertTextAfterRange([0, commandEnd(stmt)], ' || exit'),
                },
              ]
            : [],
        });
      },
    };
  },
});
