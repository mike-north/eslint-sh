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
 * uses, via `prologueOptionState`) aborts on a failed `cd` by itself, so the
 * rule stays quiet there unless `ignoreWhenErrexit` is `false`.
 *
 * Under `dialect: "bats"` the bodies of `@test` blocks and of the file's
 * top-level `setup`, `teardown`, `setup_file` and `teardown_file` functions
 * run with `errexit` on (bats-core sets it itself), so a bare `cd` directly in
 * one of them, or directly in a `( … )` subshell that is itself a statement of
 * one, fails the test and is not reported. It is reported again once the body
 * has turned `errexit` off with a plain `set +e` (or `set +o errexit`) before
 * the `cd`, until a later plain `set -e` turns it back on. Any other function,
 * any statement nested in an `if`, loop or `case`, a `$( … )` substitution, and
 * any dialect other than `bats` is read as before. `run cd x` is unaffected:
 * `run` is not a wrapper this rule follows, so the command it sees is `run`,
 * not `cd`. See `batsErrexitState` for what the rule cannot see.
 *
 * The command is recognized as the effective command after transparent
 * wrappers, so `builtin cd x` and `command cd x` are read as `cd`.
 *
 * The suggestion appends ` || exit` to the statement. It is offered only for a
 * plain statement in a command list: not when the `cd` is already part of an
 * `&&`/`||`/pipeline (appending would change what the rest of the list does),
 * negated, in the background, or carrying a here-document (the text after the
 * statement is the document body, not shell code).
 * It is also withheld when the file may install an error trap (`trap … ERR`,
 * Zsh's `trap … ZERR` or a `TRAPZERR` function): the trap does not run for
 * the left side of `||`, so the edit would silence it.
 */
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-analysis';
import type { WrapperSpec } from 'sh-analysis';

import { resolveTransparentWrappers } from './resolve-transparent-wrappers.js';
import { someShellNode } from '../language/syntax-view.js';
import type { ShellNode, ShellNodeOf } from '../language/syntax-view.js';
import type { ShellSourceCode } from '../language/shell-source-code.js';
import { createRule } from './create-rule.js';
import {
  prologueOptionState,
  resolveStrictModePrologue,
  setStatementArguments,
} from './strict-mode-prologue.js';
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

/**
 * The functions bats-core runs under `errexit` besides `@test` blocks: its
 * per-test and per-file hooks.
 *
 * @see https://bats-core.readthedocs.io/en/stable/writing-tests.html#setup-and-teardown-pre--and-post-test-hooks
 */
const BATS_ERREXIT_HOOKS: ReadonlySet<string> = new Set([
  'setup',
  'teardown',
  'setup_file',
  'teardown_file',
]);

/**
 * Whether the exit status of `stmt` is observed by the construct around it.
 * Walks outward through the constructs that pass a status along unchanged
 * (a list's right side, the last command of a group or subshell) and stops at
 * the first one that tests it or discards it.
 *
 * @internal
 */
export function isStatusChecked(
  stmt: ShellNodeOf<'Stmt'>,
  parentOf: (node: ShellNode) => ShellNode | undefined,
): boolean {
  // Each construct that passes the status along moves the question to the enclosing statement.
  for (let current = stmt; ;) {
    if (current.background) return false;
    const parent = parentOf(current);
    if (parent === undefined) return false;

    let enclosing: ShellNode | undefined;
    if (parent.type === 'BinaryCmd') {
      if (parent.x === current) return parent.op === AND_OP || parent.op === OR_OP;
      // The right side's status is the whole list's status.
      enclosing = parentOf(parent);
    } else if (parent.type === 'IfClause' || parent.type === 'WhileClause') {
      return parent.cond.at(-1) === current;
    } else if (parent.type === 'Block' || parent.type === 'Subshell') {
      if (parent.stmts.at(-1) !== current) return false;
      enclosing = parentOf(parent);
    } else {
      return false;
    }
    if (enclosing?.type !== 'Stmt') return false;
    current = enclosing;
  }
}

/** The state from recognized option changes and whether an unresolved option could alter it. @internal */
export interface ErrexitState {
  readonly enabled: boolean;
  readonly uncertain: boolean;
}

const NO_ERREXIT: ErrexitState = { enabled: false, uncertain: false };

/**
 * The known and unresolved changes to bats' `errexit`, for a statement
 * written directly in a bats `@test` body or top-level hook, or directly in a
 * `( … )` subshell that is itself such a statement. Disabled for every other
 * position, and for a statement `errexit` ignores (negated or in the
 * background).
 *
 * bats starts each test and hook with `errexit` on; the subshell inherits it,
 * so a failed `cd` ends the subshell with a failing status, which fails the
 * test. A command substitution `$( … )` is not covered: its failure is masked
 * by the command it expands in. The state is read by walking the earlier
 * statements of the same body in order, applying each plain `set` among them
 * (`set +e`, `set +o errexit`, `set -e`). Only that straight-line reading is
 * possible: a `set` inside an `if`, loop or function, in a file the test
 * `load`s, or in the hook that ran before the test, is not seen.
 *
 * Callers must have established that the file is a `bats` file.
 *
 * @internal
 */
export function batsErrexitState(
  stmt: ShellNodeOf<'Stmt'>,
  parentOf: (node: ShellNode) => ShellNode | undefined,
  sourceCode: ShellSourceCode,
): ErrexitState {
  if (stmt.background || stmt.negated) return NO_ERREXIT;
  const container = parentOf(stmt);
  let siblings: readonly ShellNodeOf<'Stmt'>[];
  let enabled = true;
  let uncertain = false;
  if (container?.type === 'Block') {
    const bodyStmt = parentOf(container);
    const decl = bodyStmt === undefined ? undefined : parentOf(bodyStmt);
    if (decl === undefined || !('body' in decl) || decl.body !== bodyStmt) return NO_ERREXIT;
    if (decl.type === 'FuncDecl') {
      const declStmt = parentOf(decl);
      const name = decl.name?.value;
      if (name === undefined || !BATS_ERREXIT_HOOKS.has(name)) return NO_ERREXIT;
      if (declStmt === undefined || parentOf(declStmt)?.type !== 'File') return NO_ERREXIT;
    }
    siblings = container.stmts;
  } else if (container?.type === 'Subshell') {
    const subshellStmt = parentOf(container);
    if (subshellStmt?.type !== 'Stmt' || subshellStmt.cmd !== container) return NO_ERREXIT;
    const inherited = batsErrexitState(subshellStmt, parentOf, sourceCode);
    if (!inherited.enabled) return inherited;
    uncertain = inherited.uncertain;
    siblings = container.stmts;
  } else {
    return NO_ERREXIT;
  }
  for (const earlier of siblings) {
    if (earlier === stmt) break;
    const parsed = setStatementArguments(earlier, sourceCode);
    if (parsed === undefined) continue;
    for (const { option, enable } of parsed.changes) {
      if (option === 'errexit') {
        enabled = enable;
        uncertain = false;
      }
    }
    if (parsed.stoppedBy === 'unknown') uncertain = true;
  }
  return { enabled, uncertain };
}

/**
 * The index just past the command and its redirections, excluding the
 * statement's trailing separator (`;`, `&`), which `Stmt.range` includes.
 */
function commandEnd(stmt: ShellNodeOf<'Stmt'>): number {
  const parts = [...(stmt.cmd === undefined ? [] : [stmt.cmd]), ...stmt.redirs];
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
    const prologue = resolveStrictModePrologue(context.settings);
    const transparentWrappers = resolveTransparentWrappers(context, TRANSPARENT_WRAPPERS);
    let errexitInForce = false;
    let errexitUncertain = false;
    let hasErrorTrap = false;

    return {
      File(node) {
        if (sourceCode.dialect !== 'posix') {
          hasErrorTrap = sourceCode.getCommandInventory().commands.some((site) => {
            const { effective, chainIndices } = site.resolveInvokedCommand({ transparentWrappers });
            return (
              (!effective.static || effective.text === 'trap') &&
              site.argv
                .slice((chainIndices.at(-1) ?? 0) + 1)
                .some((word) => !word.static || /^(?:SIG)?(?:ERR|ZERR)$/iu.test(word.text))
            );
          });
        }
        // Zsh also runs a function named TRAPZERR on failure; defining it,
        // directly or through the `functions` parameter, installs the trap.
        if (sourceCode.dialect === 'zsh' && !hasErrorTrap) {
          hasErrorTrap = someShellNode(node, (part) =>
            part.type === 'FuncDecl'
              ? [part.name, ...part.names].some((name) => name?.value === 'TRAPZERR')
              : part.type === 'Assign' && part.name?.value === 'functions',
          );
        }
        if (options.ignoreWhenErrexit === false) return;
        const { enabled, hasUnknownOptions } = prologueOptionState(node, sourceCode, prologue);
        errexitInForce = enabled.has('errexit');
        errexitUncertain = hasUnknownOptions;
      },
      CallExpr(node) {
        if (errexitInForce) return;
        const invoked = sourceCode.resolveInvokedCommand(node, {
          transparentWrappers,
        });
        if (invoked?.effective.static !== true || !DIRECTORY_COMMANDS.has(invoked.effective.text)) {
          return;
        }
        const command = invoked.effective.text;

        const stmt = sourceCode.getParent(node);
        if (stmt?.type !== 'Stmt') return;
        const parentOf = (n: ShellNode) => sourceCode.getParent(n);
        if (isStatusChecked(stmt, parentOf)) return;
        const batsErrexit =
          sourceCode.dialect === 'bats' ? batsErrexitState(stmt, parentOf, sourceCode) : NO_ERREXIT;
        if (batsErrexit.enabled) return;

        const container = parentOf(stmt);
        const hasHeredoc = stmt.redirs.some((r) => r.hdoc !== undefined);
        const canAppend =
          !errexitUncertain &&
          !hasErrorTrap &&
          !batsErrexit.uncertain &&
          !stmt.background &&
          !stmt.negated &&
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
