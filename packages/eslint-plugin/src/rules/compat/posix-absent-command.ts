/**
 * How a POSIX-only compat rule finds a use of a command word POSIX sh lacks.
 *
 * Under `dialect: "posix"` the parser has no `[[` clause, `let` clause or
 * similar: it reads `[[ a ]]`, `let n=1` and `source f` as ordinary commands,
 * so the rules recognize them by the command they run. That reading is shared
 * here so the three rules agree on what counts as a use:
 *
 * - **It is the effective command**, after following transparent wrappers,
 *   which is what actually runs (`command let n=1` fails on dash as `let n=1`
 *   does). `command -v let` asks a question instead of running `let`, and
 *   resolves to no such command.
 * - **A shell without the construct can reach it.** These constructs are
 *   commands, not syntax, so a POSIX shell only fails when it runs one. A script
 *   meant for `sh` can hold a branch for one shell, and dash never enters it:
 *   `if [ -n "${BASH_VERSION-}" ]; then source ~/.bashrc; fi`. Such a use is not
 *   reported, because the finding's claim would be false.
 *
 * Recognizing that branch is deliberately shallow and syntactic, like the guard
 * in `require-tty-guard`: no dataflow, and only the shapes {@link isGuarded}
 * lists, each testing one of `BASH_VERSION`, `KSH_VERSION` or `ZSH_VERSION`
 * directly. Anything else, including a version captured in another variable,
 * reports.
 */
import { resolveWordTextAtPosition } from '../../language/word-resolution.js';
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-analysis';
import type { WrapperSpec } from 'sh-analysis';

import { resolveTransparentWrappers } from '../resolve-transparent-wrappers.js';
import type { TransparentWrappersBindingContext } from '../resolve-transparent-wrappers.js';
import type { ShellSourceCode } from '../../language/shell-source-code.js';
import type { ShellNode, ShellNodeOf } from '../../language/syntax-view.js';
import { BUILTIN_WRAPPER } from '../transparent-wrappers.js';

/**
 * The wrappers followed to find the command an invocation runs:
 * `sh-analysis`'s defaults (which include `command`) plus Bash's `builtin`.
 */
const TRANSPARENT_WRAPPERS: readonly WrapperSpec[] = [
  ...DEFAULT_TRANSPARENT_WRAPPERS,
  BUILTIN_WRAPPER,
];

/** `sh-ast`'s `BinCmdOperator` codes for `&&` and `||`, which the lint view preserves. */
const AND_STMT = 11;
const OR_STMT = 12;

/**
 * The source text of a word that reads a shell's own version variable: `$X`,
 * `${X}`, `${X-}` or `${X:-}`, quoted or not. dash sets none of these variables.
 */
const SHELL_VERSION_WORD =
  /^"?\$(?:\{(?:BASH|KSH|ZSH)_VERSION(?::?-)?\}|(?:BASH|KSH|ZSH)_VERSION)"?$/u;

/** What a shell-version test says about the running shell when it succeeds. */
type ShellVersionTest = 'set' | 'unset';

/**
 * What `stmt` tests, when it is exactly `[ -n V ]`, `test -n V` (`set`) or the
 * `-z` forms (`unset`) for a version variable `V`, not negated. Anything else
 * is `undefined`.
 */
function shellVersionTest(
  sourceCode: ShellSourceCode,
  stmt: ShellNode | undefined,
): ShellVersionTest | undefined {
  if (stmt?.type !== 'Stmt' || stmt.negated || stmt.cmd?.type !== 'CallExpr') return undefined;
  const { args } = stmt.cmd;
  const name = sourceCode.getCommandName(stmt.cmd);
  if (args.length !== (name === '[' ? 4 : name === 'test' ? 3 : 0)) return undefined;
  if (name === '[' && resolveWordTextAtPosition(sourceCode, args[3]) !== ']') return undefined;
  if (!SHELL_VERSION_WORD.test(sourceCode.getText(args[2]))) return undefined;
  const operator = resolveWordTextAtPosition(sourceCode, args[1]);
  if (operator === '-n') return 'set';
  return operator === '-z' ? 'unset' : undefined;
}

/**
 * Whether `stmt` leaves the script or function unless a version variable is
 * set: `[ -n V ] || exit` or `[ -z V ] && exit`, with `exit` or `return`.
 */
function leavesUnlessVersioned(sourceCode: ShellSourceCode, stmt: ShellNode): boolean {
  if (stmt.type !== 'Stmt' || stmt.cmd?.type !== 'BinaryCmd') return false;
  const { op, x, y } = stmt.cmd;
  const test = shellVersionTest(sourceCode, x);
  if (!((op === OR_STMT && test === 'set') || (op === AND_STMT && test === 'unset'))) return false;
  if (y?.cmd?.type !== 'CallExpr') return false;
  const name = sourceCode.getCommandName(y.cmd);
  return name === 'exit' || name === 'return';
}

/**
 * Whether only a shell that sets a version variable can run `node`, because it
 * sits in one of these:
 *
 * - the `then` body of `if [ -n V ]`, or the `else` body of `if [ -z V ]`;
 * - the right side of `[ -n V ] && …` or `[ -z V ] || …`;
 * - a statement list, after an earlier `[ -n V ] || exit` or `[ -z V ] && exit`
 *   in that list (the file, or a `{ … }` block such as a function body).
 */
function isGuarded(sourceCode: ShellSourceCode, node: ShellNode): boolean {
  let child = node;
  for (let parent = sourceCode.getParent(child); parent; parent = sourceCode.getParent(child)) {
    if (parent.type === 'IfClause' && parent.cond.length === 1) {
      const test = shellVersionTest(sourceCode, parent.cond[0]);
      if (test === 'set' && parent.then.some((stmt) => stmt === child)) return true;
      if (test === 'unset' && parent.else === child) return true;
    } else if (parent.type === 'BinaryCmd' && parent.y === child) {
      const test = shellVersionTest(sourceCode, parent.x);
      if (
        (parent.op === AND_STMT && test === 'set') ||
        (parent.op === OR_STMT && test === 'unset')
      ) {
        return true;
      }
    } else if (parent.type === 'File' || parent.type === 'Block') {
      const index = parent.stmts.findIndex((stmt) => stmt === child);
      if (parent.stmts.slice(0, index).some((stmt) => leavesUnlessVersioned(sourceCode, stmt))) {
        return true;
      }
    }
    child = parent;
  }
  return false;
}

/**
 * Builds a lookup for the word that names `command` when an invocation runs it
 * and the target shell can reach it outside a shell-version guard. Resolve
 * the wrapper table once for the file, rather than once per invocation.
 * Reporting this word matters for `[[`: the parser can end that command at
 * the first boolean operator, so the whole node is not the expression.
 * @internal
 */
export function reachableCommandWord(
  context: TransparentWrappersBindingContext,
  command: string,
): (node: ShellNodeOf<'CallExpr'>) => ShellNode | undefined {
  const { sourceCode } = context;
  const transparentWrappers = resolveTransparentWrappers(context, TRANSPARENT_WRAPPERS);
  return (node) => {
    const invoked = sourceCode.resolveInvokedCommand(node, { transparentWrappers });
    if (invoked?.effective.static !== true || invoked.effective.text !== command) return undefined;
    if (isGuarded(sourceCode, node)) return undefined;
    return node.args[invoked.chainIndices.at(-1) ?? 0];
  };
}
