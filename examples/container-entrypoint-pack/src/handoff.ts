/**
 * Decides whether a statement hands the process off with `exec`, for `require-exec-handoff`.
 *
 * An entrypoint ends in a hand-off when, whichever path the shell takes, its last act is
 * `exec <command>`. Three shapes are common and are recognised:
 *
 * - a plain `exec <command>`, also through `command` or `builtin` (`command exec nginx`), which
 *   only bypass shell functions named `exec`;
 * - an `if` or `case` that cannot fall through (an `if` has an `else`, a `case` has a `*` arm)
 *   and whose every branch ends in a hand-off;
 * - a call to a function of the same file whose body ends in a hand-off (`main() { exec nginx; }`).
 *
 * Anything else is not a hand-off. In particular a branch that ends in `exit` or in an ordinary
 * command is not one: the question is whether the shell is replaced, not whether it stops.
 */
import type { ShellNodeOf, ShellSourceCode, WrapperSpec } from '@eslint-sh/eslint-plugin';
import { DEFAULT_TRANSPARENT_WRAPPERS } from '@eslint-sh/eslint-plugin/syntax/analyze';

/** Words that may precede `exec` without changing what it does. */
const TRANSPARENT_BEFORE_EXEC: ReadonlySet<string> = new Set(['command', 'builtin']);

/** The top-level shell functions of a script by name; a later definition replaces an earlier one. */
function functionsOf(
  statements: readonly ShellNodeOf<'Stmt'>[],
): ReadonlyMap<string, ShellNodeOf<'FuncDecl'>> {
  const functions = new Map<string, ShellNodeOf<'FuncDecl'>>();
  for (const { cmd } of statements) {
    if (cmd?.type === 'FuncDecl' && cmd.name !== undefined) {
      functions.set(cmd.name.value, cmd);
    }
  }
  return functions;
}

/**
 * The wrappers followed when looking for `exec`: the defaults, which know `command`, plus
 * `builtin`, which they do not. Without it `builtin exec nginx` would resolve to the command
 * `builtin` and look like a script that never hands off. Marking it as a shell
 * builtin keeps an external executable with that basename from gaining its grammar.
 */
const WRAPPERS: readonly WrapperSpec[] = [
  ...DEFAULT_TRANSPARENT_WRAPPERS,
  { names: ['builtin'], shellBuiltin: true },
];

/** Whether `call` is `exec` (possibly behind `command`/`builtin`) with a command to run. */
function isExecWithCommand(sourceCode: ShellSourceCode, call: ShellNodeOf<'CallExpr'>): boolean {
  const resolution = sourceCode.resolveInvokedCommand(call, { transparentWrappers: WRAPPERS });
  if (resolution === null) return false;
  const { chain } = resolution;
  const execIndex = chain.findIndex((word) => word.static && word.text === 'exec');
  return (
    execIndex !== -1 &&
    // Something must follow `exec`; `exec >log` alone replaces nothing.
    execIndex < chain.length - 1 &&
    chain.slice(0, execIndex).every((word) => word.static && TRANSPARENT_BEFORE_EXEC.has(word.text))
  );
}

/** The decision procedure for one script; create it once per file. @internal */
export class HandoffAnalysis {
  readonly #sourceCode: ShellSourceCode;
  readonly #functions: ReadonlyMap<string, ShellNodeOf<'FuncDecl'>>;

  constructor(sourceCode: ShellSourceCode) {
    this.#sourceCode = sourceCode;
    this.#functions = functionsOf(sourceCode.ast.stmts);
  }

  /** Whether the script declares a top-level function named `name`. */
  definesFunction(name: string): boolean {
    return this.#functions.has(name);
  }

  /** Whether the statement `statement` ends in a hand-off on every path through it. */
  endsInHandoff(statement: ShellNodeOf<'Stmt'>, calling: ReadonlySet<string> = new Set()): boolean {
    if (statement.background || statement.negated) return false;
    const command = statement.cmd;
    if (command === undefined) return false;

    switch (command.type) {
      case 'CallExpr':
        return this.#callEndsInHandoff(command, calling);
      case 'Block':
        return this.#sequenceEndsInHandoff(command.stmts, calling);
      case 'IfClause':
        return this.#ifEndsInHandoff(command, calling);
      case 'CaseClause':
        return this.#caseEndsInHandoff(command, calling);
      default:
        return false;
    }
  }

  /** A sequence ends in a hand-off when its last statement does; an empty one does not. */
  #sequenceEndsInHandoff(
    statements: readonly ShellNodeOf<'Stmt'>[],
    calling: ReadonlySet<string>,
  ): boolean {
    const last = statements.at(-1);
    return last !== undefined && this.endsInHandoff(last, calling);
  }

  /** `exec …`, or a call of a same-file function that itself ends in a hand-off. */
  #callEndsInHandoff(call: ShellNodeOf<'CallExpr'>, calling: ReadonlySet<string>): boolean {
    if (isExecWithCommand(this.#sourceCode, call)) return true;
    const name = this.#sourceCode.getCommandName(call);
    const declaration = name === null ? undefined : this.#functions.get(name);
    // A function that is already being followed is recursion, which never reaches an `exec`.
    if (name === null || declaration === undefined || calling.has(name)) return false;
    const { body } = declaration;
    return body !== undefined && this.endsInHandoff(body, new Set([...calling, name]));
  }

  /**
   * `if` ends in a hand-off when it has an `else` (or an `elif` chain ending in one) and each
   * branch does. Without an `else`, the shell falls through when the condition fails.
   */
  #ifEndsInHandoff(clause: ShellNodeOf<'IfClause'>, calling: ReadonlySet<string>): boolean {
    if (!this.#sequenceEndsInHandoff(clause.then, calling)) return false;
    const otherwise = clause.else;
    if (otherwise === undefined) return false;
    // A plain `else` is an `IfClause` with no condition; an `elif` has one and continues the chain.
    return otherwise.cond.length === 0
      ? this.#sequenceEndsInHandoff(otherwise.then, calling)
      : this.#ifEndsInHandoff(otherwise, calling);
  }

  /**
   * `case` ends in a hand-off when a `*` arm exists and every arm does. */
  #caseEndsInHandoff(clause: ShellNodeOf<'CaseClause'>, calling: ReadonlySet<string>): boolean {
    const { items } = clause;
    const hasDefault = items.some((item) =>
      item.patterns.some((pattern) => this.#sourceCode.getText(pattern) === '*'),
    );
    return hasDefault && items.every((item) => this.#sequenceEndsInHandoff(item.stmts, calling));
  }
}
