/**
 * `sh/require-tty-guard`: a command that waits for input from the terminal
 * (`read`, `select`, or any configured command) must be guarded by a
 * check that stdin is a terminal, or must have its input supplied explicitly.
 *
 * An unguarded interactive prompt hangs forever when a script runs without a
 * terminal (CI, cron, an agent's tool call), and in automation it reads
 * whatever happens to be on stdin. The rule is **purely syntactic**: it never
 * tracks data or control flow, so its notion of "guarded" is deliberately
 * shallow and exactly this:
 *
 * - **Guarded by a test.** The command is lexically inside the `then`/`else`
 *   body of an `if` whose condition contains a TTY test, or it is the right
 *   side of an `&&` whose left side contains one. A TTY test is `[ -t 0 ]`,
 *   `test -t 0` or `[[ -t 0 ]]`; only file descriptor `0` counts. A test
 *   that stdin is a pipe (`[ -p /dev/stdin ]`, `test -p /dev/fd/0`,
 *   `[[ -p /dev/stdin ]]`) guards the same way: the guarded `read` then runs
 *   only when its input comes from a pipe, never a terminal. A guard
 *   anywhere else (an earlier statement, a calling function, a `||` exit, a
 *   `while` condition) is not seen.
 * - **Input supplied explicitly.** The command, or any enclosing statement
 *   (so `while read …; done < file` is covered), redirects fd 0 from a file,
 *   here-document, or here-string; or it is the right side of a pipe; or it is
 *   a `read -u N` from a descriptor other than 0.
 *
 * `select` is parsed as a loop, not a command, so it is recognized from the
 * loop node. Command names are read through `ShellSourceCode.getCommandName`,
 * so a dynamic command word is never matched.
 *
 * The suggestion wraps the offending statement in `if [ -t 0 ]; then … fi`.
 */
import type { ShellNode, ShellNodeOf } from '../language/syntax-view.js';
import type { ShellSourceCode } from '../language/shell-source-code.js';
import { createRule } from './create-rule.js';
import { lineBreakOf } from '../language/line-breaks.js';

/** Registry name of this rule. */
const RULE_NAME = 'require-tty-guard';

/** The interactive commands checked when `commands` is not configured. */
const DEFAULT_COMMANDS: readonly string[] = ['read', 'select'];

/**
 * The options of `sh/require-tty-guard`.
 *
 * @internal
 */
export interface RequireTtyGuardOptions {
  /** Replaces the default interactive commands (`read`, `select`). */
  readonly commands?: readonly string[];
}

/** Message ids of this rule. @internal */
export type RequireTtyGuardMessageId = 'unguardedInteractive' | 'wrapInTtyGuard';

/**
 * Operator codes of the faithful syntax tree (`sh-ast`'s `BinCmdOperator` and
 * `RedirOperator` values, which the lint view preserves as numbers).
 */
const AND_STMT = 11;
const OR_STMT = 12;
const PIPE = 13;
const PIPE_ALL = 14;
const REDIRECT_INPUT_OPS: ReadonlySet<number> = new Set([
  65, // `<`
  66, // `<>`
  67, // `<&`
  71, // `<<`
  72, // `<<-`
  73, // `<<<`
]);
const DUP_INPUT = 67;
/** The `-t` unary test operator (`sh-ast`'s `TsFdTerm`). */
const TS_FD_TERM = 123;
/** The `-p` unary test operator (`sh-ast`'s `TsNmPipe`). */
const TS_NAMED_PIPE = 110;

/**
 * The paths that name the shell's own standard input, so that a `-p` test of
 * one asks whether stdin is a pipe.
 */
const STDIN_PATHS: ReadonlySet<string | null> = new Set(['/dev/stdin', '/dev/fd/0']);

/**
 * Read options that consume an argument, so the next word is not a variable
 * name or another option cluster.
 */
const READ_ARG_FLAGS: ReadonlySet<string> = new Set(['a', 'd', 'i', 'n', 'N', 'p', 't', 'u']);

/** The static text of `node` if it is a `Word` with a known value. */
function textOf(sourceCode: ShellSourceCode, node: ShellNode | undefined): string | null {
  return node === undefined ? null : sourceCode.resolveWordText(node);
}

/**
 * Whether `call` is a `[ … ]` or `test …` command that tests what stdin is:
 * `-t 0` (a terminal) or `-p /dev/stdin` (a pipe). The operator and its
 * operand must appear as two adjacent static words.
 */
function isCommandTtyTest(call: ShellNodeOf<'CallExpr'>, sourceCode: ShellSourceCode): boolean {
  const name = sourceCode.getCommandName(call);
  if (name !== '[' && name !== 'test') return false;
  const words = call.args.map((word) => textOf(sourceCode, word));
  return words.some(
    (word, i) =>
      (word === '-t' && words[i + 1] === '0') || (word === '-p' && STDIN_PATHS.has(words[i + 1])),
  );
}

/**
 * Whether `test` is a `[[ -t 0 ]]` or `[[ -p /dev/stdin ]]` unary test. The
 * operator is checked first: only a file test's operand is a word, while the
 * operand of `!` is another test expression.
 */
function isClauseTtyTest(test: ShellNodeOf<'UnaryTest'>, sourceCode: ShellSourceCode): boolean {
  if (test.op === TS_FD_TERM) return textOf(sourceCode, test.x) === '0';
  if (test.op === TS_NAMED_PIPE) return STDIN_PATHS.has(textOf(sourceCode, test.x));
  return false;
}

/** Whether `inner` lies within `outer`, by source range. */
function within(inner: ShellNode, outer: readonly [number, number]): boolean {
  return inner.range[0] >= outer[0] && inner.range[1] <= outer[1];
}

/** The source range covering a list of statements, or `null` if empty. */
function listRange(stmts: readonly ShellNode[]): readonly [number, number] | null {
  if (stmts.length === 0) return null;
  return [stmts[0].range[0], stmts[stmts.length - 1].range[1]];
}

/**
 * Whether a redirect on a statement feeds fd 0 from an explicit source:
 * `< file`, `0< file`, `<<`, `<<<`, `<> file`, or `<&N` for `N` other than 0.
 */
function redirectsStdin(stmt: ShellNodeOf<'Stmt'>, sourceCode: ShellSourceCode): boolean {
  return stmt.redirs.some((redir) => {
    if (!REDIRECT_INPUT_OPS.has(redir.op)) return false;
    const fd = redir.n === undefined ? '0' : redir.n.value;
    if (fd !== '0') return false;
    return redir.op !== DUP_INPUT || textOf(sourceCode, redir.word) !== '0';
  });
}

/**
 * Whether a `read` takes input from a descriptor other than 0 (`-u 3`,
 * `-u3`, `-ru 3`). A non-static descriptor counts as non-zero, because the
 * rule cannot show it is stdin. Option parsing stops at `--` or the first
 * non-option word.
 */
function readsFromOtherFd(call: ShellNodeOf<'CallExpr'>, sourceCode: ShellSourceCode): boolean {
  const words = call.args.slice(1);
  for (let i = 0; i < words.length; i += 1) {
    const text = textOf(sourceCode, words[i]);
    if (text === null || !text.startsWith('-') || text === '-' || text === '--') return false;
    for (let j = 1; j < text.length; j += 1) {
      const flag = text.charAt(j);
      if (!READ_ARG_FLAGS.has(flag)) continue;
      const rest = text.slice(j + 1);
      if (flag === 'u') {
        const fd = rest === '' ? textOf(sourceCode, words[i + 1]) : rest;
        return fd !== '0';
      }
      if (rest === '') i += 1;
      break;
    }
  }
  return false;
}

/**
 * Whether the exit status of `stmt` steers control flow: it is a condition of
 * `if`/`while`/`until`, or an operand of `&&`/`||`. Wrapping such a statement
 * in `if … fi` would replace its status with the `if`'s (0 when the guard
 * fails), changing which way the construct goes, so no suggestion is offered.
 */
function isControlFlowOperand(stmt: ShellNodeOf<'Stmt'>, sourceCode: ShellSourceCode): boolean {
  const parent = sourceCode.getParent(stmt);
  if (parent === undefined) return false;
  if (parent.type === 'BinaryCmd') return parent.op === AND_STMT || parent.op === OR_STMT;
  if (parent.type === 'IfClause' || parent.type === 'WhileClause') {
    return [...parent.cond, ...parent.condlast].includes(stmt);
  }
  return false;
}

/** Built-in rule `sh/require-tty-guard`. @internal */
export const requireTtyGuard = createRule<[RequireTtyGuardOptions?], RequireTtyGuardMessageId>({
  name: RULE_NAME,
  meta: {
    type: 'suggestion',
    docs: {
      description: 'Require interactive commands such as `read` to be guarded by `[ -t 0 ]`',
    },
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: {
          commands: { type: 'array', items: { type: 'string', minLength: 1 } },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      unguardedInteractive:
        '`{{command}}` waits for terminal input and hangs when stdin is not a terminal. Guard it with `[ -t 0 ]` or supply its input with a redirection.',
      wrapInTtyGuard: 'Wrap the statement in `if [ -t 0 ]; then … fi`.',
    },
  },
  create(context) {
    const { sourceCode } = context;
    const commands = new Set(context.options[0]?.commands ?? DEFAULT_COMMANDS);
    // Interactive commands found in the file, checked once every guard is known.
    const candidates: { node: ShellNode; name: string }[] = [];
    const guards: ShellNode[] = [];

    /** Whether any TTY test lies inside `range`. */
    const guardIn = (range: readonly [number, number] | null): boolean =>
      range !== null && guards.some((guard) => within(guard, range));

    /** Whether `node` is a statement-list child inside a guarding `if`/`&&`. */
    const isGuarded = (node: ShellNode): boolean => {
      let child: ShellNode = node;
      for (let parent = sourceCode.getParent(child); parent; parent = sourceCode.getParent(child)) {
        if (parent.type === 'IfClause') {
          const cond = listRange([...parent.cond, ...parent.condlast]);
          const inCond = cond !== null && within(child, cond);
          if (!inCond && guardIn(cond)) return true;
        } else if (parent.type === 'BinaryCmd' && parent.op === AND_STMT) {
          if (parent.y === child && parent.x !== undefined && guardIn(parent.x.range)) return true;
        }
        child = parent;
      }
      return false;
    };

    /** Whether stdin is supplied to `node` by a redirect or a pipe. */
    const hasExplicitInput = (node: ShellNode): boolean => {
      let child: ShellNode = node;
      for (let parent = sourceCode.getParent(child); parent; parent = sourceCode.getParent(child)) {
        if (parent.type === 'Stmt' && redirectsStdin(parent, sourceCode)) return true;
        // A coprocess body reads the coprocess's own input pipe, never the
        // terminal, so a terminal guard is meaningless there.
        if (parent.type === 'CoprocClause') return true;
        if (
          parent.type === 'BinaryCmd' &&
          (parent.op === PIPE || parent.op === PIPE_ALL) &&
          parent.y === child
        ) {
          return true;
        }
        child = parent;
      }
      return false;
    };

    return {
      CallExpr(node) {
        if (isCommandTtyTest(node, sourceCode)) guards.push(node);
        const name = sourceCode.getCommandName(node);
        if (name === null || !commands.has(name)) return;
        if (name === 'read' && readsFromOtherFd(node, sourceCode)) return;
        candidates.push({ node, name });
      },
      UnaryTest(node) {
        if (isClauseTtyTest(node, sourceCode)) guards.push(node);
      },
      ForClause(node) {
        if (node.select && commands.has('select')) {
          candidates.push({ node, name: 'select' });
        }
      },
      'File:exit'() {
        for (const { node, name } of candidates) {
          if (hasExplicitInput(node) || isGuarded(node)) continue;
          const stmt = sourceCode.getParent(node);
          // A statement that runs in the background cannot be wrapped without
          // changing what is backgrounded, so it gets no suggestion.
          const wrappable =
            stmt?.type === 'Stmt' && !stmt.background && !isControlFlowOperand(stmt, sourceCode);
          context.report({
            node,
            messageId: 'unguardedInteractive',
            data: { command: name },
            suggest: wrappable
              ? [
                  {
                    messageId: 'wrapInTtyGuard',
                    fix: (fixer) => {
                      // A statement's own range also covers a trailing `;`, which
                      // must stay outside the wrapper, so the end is taken from
                      // the command and its redirections.
                      const end = Math.max(
                        ...(stmt.cmd === undefined ? [] : [stmt.cmd.range[1]]),
                        ...stmt.redirs.map((redir) => redir.range[1]),
                      );
                      const text = sourceCode.text.slice(stmt.range[0], end);
                      // A multi-line statement may end in a here-document
                      // terminator, which must stay alone on its line.
                      const eol = lineBreakOf(sourceCode.text);
                      const body = text.includes('\n')
                        ? `if [ -t 0 ]; then${eol}${text}${eol}fi`
                        : `if [ -t 0 ]; then ${text}; fi`;
                      return fixer.replaceTextRange([stmt.range[0], end], body);
                    },
                  },
                ]
              : [],
          });
        }
      },
    };
  },
});
