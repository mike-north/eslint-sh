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
 *   `test -t 0` or `[[ -t 0 ]]`; only file descriptor `0` counts. A guard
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
 * It is withheld when another command shares the line that opens the
 * statement's here-document, because the statement's source range runs on to
 * that here-document's terminator and would carry the other command into the
 * guard.
 */
import {
  analysisDialect,
  describeWordAtPosition,
  isSingleField,
  resolveWordTextAtPosition,
} from '../language/word-resolution.js';
import { DashHdoc, Hdoc } from 'sh-ast';
import { someShellNode } from '../language/syntax-view.js';
import type { ShellNode, ShellNodeOf } from '../language/syntax-view.js';
import type { ShellSourceCode } from '../language/shell-source-code.js';
import { createRule } from './create-rule.js';
import { lineBreakOf, shellLineBreakOf } from '../language/line-breaks.js';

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
  /** Commands added to the replacement list, or to `read` and `select` when it is omitted. */
  readonly additionalCommands?: readonly string[];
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

/** Decimal timeout accepted by Bash read, including signs and zero spellings. */
const BASH_READ_TIMEOUT = /^(?:\+?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]*)|-(?:0+(?:\.0*)?|\.0*))$/u;
const MKSH_READ_TIMEOUT = /^[0-9]+(?:\.[0-9]+)?$/u;

/** Flags whose argument is required, and switches that leave stdin selected. */
const READ_FLAGS = {
  bash: { operands: 'adinNptu', switches: 'Eers' },
  posix: { operands: 'p', switches: 'r' },
  mksh: { operands: 'adnNt', switches: 'Ars' },
  zsh: { operands: 'du', switches: 'Aers' },
} as const;

/** Decimal spellings of fd 0 and supported alternate descriptors. */
function descriptorInput(
  target: string | null,
  dialect: keyof typeof READ_FLAGS,
  redirect: boolean,
): InputSource {
  if (target === null) return 'unknown';
  if (redirect && target === '-') return 'explicit';
  if (target === 'p' && (dialect === 'mksh' || dialect === 'zsh')) return 'explicit';

  const numeric =
    dialect === 'posix' || dialect === 'mksh'
      ? /^[0-9]$/u
      : redirect
        ? dialect === 'bash'
          ? /^[0-9]+-?$/u
          : /^[0-9]+$/u
        : /^[ \t\n\r\f\v]*[+-]?[0-9]+$/u;
  if (!numeric.test(target)) return 'unknown';
  const fd = Number(redirect ? target.replace(/-$/u, '') : target);
  if (!Number.isSafeInteger(fd) || fd < 0 || fd > 2_147_483_647) return 'unknown';
  if (fd > 0) return 'explicit';
  return redirect && target.endsWith('-') ? 'unknown' : 'stdin';
}

/** The static text of `node` if it is a `Word` with a known value. */
function textOf(sourceCode: ShellSourceCode, node: ShellNode | undefined): string | null {
  return node?.type === 'Word' ? resolveWordTextAtPosition(sourceCode, node) : null;
}

/**
 * Whether `call` is a `[ … -t 0 … ]` or `test … -t 0 …` command. `-t 0` must
 * appear as two adjacent static words.
 */
function isCommandTtyTest(call: ShellNodeOf<'CallExpr'>, sourceCode: ShellSourceCode): boolean {
  const name = sourceCode.getCommandName(call);
  if (name !== '[' && name !== 'test') return false;
  const words = call.args.map((word) => textOf(sourceCode, word));
  return words.some((word, i) => word === '-t' && words[i + 1] === '0');
}

/** Whether `test` is a `[[ -t 0 ]]` unary test. */
function isClauseTtyTest(test: ShellNodeOf<'UnaryTest'>, sourceCode: ShellSourceCode): boolean {
  return (
    test.op === TS_FD_TERM &&
    test.x?.type === 'Word' &&
    resolveWordTextAtPosition(sourceCode, test.x) === '0'
  );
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

/** What the rule can establish about the command's input source. @internal */
export type InputSource = 'stdin' | 'explicit' | 'unknown' | 'terminal';

/**
 * Whether a redirect feeds fd 0 from an explicit source:
 * `< file`, `0< file`, `<<`, `<<<`, `<> file`, a known nonzero descriptor,
 * a Zsh or mksh coprocess (`<&p`), or a closed descriptor (`<&-`).
 */
function redirectedInput(stmt: ShellNodeOf<'Stmt'>, sourceCode: ShellSourceCode): InputSource {
  const dialect = analysisDialect(sourceCode.dialect);
  let input: InputSource = 'stdin';
  for (const redir of stmt.redirs) {
    if (!REDIRECT_INPUT_OPS.has(redir.op)) continue;
    const fd = redir.n === undefined ? '0' : redir.n.value;
    if (fd !== '0' && !((dialect === 'bash' || dialect === 'zsh') && /^0+$/u.test(fd))) continue;
    if (redir.op !== DUP_INPUT) return 'explicit';
    const duplicated = descriptorInput(textOf(sourceCode, redir.word), dialect, true);
    if (duplicated === 'explicit') return 'explicit';
    if (duplicated === 'unknown') input = 'unknown';
  }
  return input;
}

/**
 * The final input descriptor selected by `read`. An unresolved option or
 * operand can change subsequent option parsing. Even when the final descriptor
 * is zero, an earlier nonzero descriptor can fail Bash's checks before the read.
 */
function readInput(call: ShellNodeOf<'CallExpr'>, sourceCode: ShellSourceCode): InputSource {
  const dialect = analysisDialect(sourceCode.dialect);
  const { operands, switches } = READ_FLAGS[dialect];
  const words = call.args
    .slice(1)
    .map((word) => describeWordAtPosition(sourceCode, word))
    .filter((facts) => facts.fields.max !== 0);
  let input: InputSource = 'stdin';
  let checkedAlternateDescriptor = false;
  // Zsh's -p flag reads the coprocess wherever it appears; `-u p` selects it
  // only until a later -u selects another descriptor.
  let usesCoprocess = false;
  let coprocessDescriptor = false;
  let readsKeys = false;
  let readsAnswer = false;
  let selectedDescriptor = false;
  let uncertainArguments = false;
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    if (!isSingleField(word)) return 'unknown';
    if (!word.resolution.static) {
      if (word.knownPrefix === '' || word.knownPrefix.startsWith('-')) return 'unknown';
      // Option processing stops here. The variable operand can still be invalid.
      uncertainArguments = true;
      break;
    }
    const text = word.resolution.text;
    if (!text.startsWith('-') || text === '-' || text === '--') break;
    for (let j = 1; j < text.length; j += 1) {
      const flag = text.charAt(j);
      const rest = text.slice(j + 1);
      if (switches.includes(flag)) continue;
      // Zsh's -q, like -k, reads one character from the terminal unless -u
      // or -p selects another descriptor, even when stdin is redirected.
      if (dialect === 'zsh' && flag === 'q') {
        readsKeys = true;
        readsAnswer = true;
        continue;
      }
      if (dialect === 'zsh' && flag === 'k') {
        readsKeys = true;
        if (rest !== '') {
          if (!/^[0-9]+$/u.test(rest)) return 'unknown';
        } else {
          const next = words.at(i + 1)?.resolution;
          if (next?.static && /^[0-9]+$/u.test(next.text)) i++;
        }
        break;
      }
      if (flag === 'p' && (dialect === 'mksh' || dialect === 'zsh')) {
        if (dialect === 'zsh') usesCoprocess = true;
        input = 'explicit';
        checkedAlternateDescriptor = true;
        continue;
      }
      // mksh's -u takes an optional attached descriptor. -u with no digits
      // selects stdin and leaves the next word to be read as a variable name.
      if (flag === 'u' && dialect === 'mksh') {
        input = descriptorInput(rest === '' ? '0' : rest, dialect, false);
        if (input === 'unknown') return input;
        checkedAlternateDescriptor ||= input === 'explicit';
        break;
      }
      if (!operands.includes(flag)) return 'unknown';
      let operand: string | null = rest;
      if (rest === '') {
        const next = words.at(++i);
        if (next === undefined || !isSingleField(next)) return 'unknown';
        operand = next.resolution.static ? next.resolution.text : null;
        // These arguments can be any one string. Keep uncertain expansions
        // out of the proposed edit when read still uses stdin.
        uncertainArguments ||= operand === null;
      }
      if (flag === 'u') {
        selectedDescriptor = true;
        coprocessDescriptor = dialect === 'zsh' && operand === 'p';
        input = descriptorInput(operand, dialect, false);
        if (input === 'unknown') return input;
        checkedAlternateDescriptor ||= input === 'explicit';
      } else if (flag === 't') {
        const timeout = dialect === 'bash' ? BASH_READ_TIMEOUT : MKSH_READ_TIMEOUT;
        if (operand === null || !timeout.test(operand)) return 'unknown';
      } else if (
        (flag === 'n' || flag === 'N') &&
        (operand === null || !/^[0-9]+$/u.test(operand) || Number(operand) > 2_147_483_647)
      ) {
        return 'unknown';
      } else if (flag === 'a' && (operand === null || !/^[A-Za-z_][A-Za-z_0-9]*$/u.test(operand))) {
        return 'unknown';
      }
      break;
    }
  }
  if (usesCoprocess || coprocessDescriptor) return 'explicit';
  if (readsKeys && !selectedDescriptor) return 'terminal';
  // `read -q` from a selected stdin can still fail on its operands (such as
  // `-A` with two names); a guard would turn that failure into success.
  if (readsAnswer && input === 'stdin') return 'unknown';
  return input === 'stdin' && (checkedAlternateDescriptor || uncertainArguments)
    ? 'unknown'
    : input;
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

/** Redirection operators that open a here-document (`<<`, `<<-`), whose body follows the line. */
const HEREDOC_OPERATORS: ReadonlySet<unknown> = new Set([Hdoc, DashHdoc]);

/**
 * Whether other source shares the line that opens one of `stmt`'s
 * here-documents. A here-document's body follows that line, so the statement's
 * range reaches the body's terminator and covers whatever else sits on the
 * opener line (`read x 3<<EOF; echo hi`, a trailing comment): wrapping the
 * range would put that source inside the guard, where it runs only on a
 * terminal. A bare `;` after the opener belongs to the statement and does not
 * count. The opener line is read from the end of the statement's inline
 * tokens (its command, its redirections' operators and words), so the
 * statement's own further redirections on that line are not foreign.
 */
function sharesHeredocOpenerLine(stmt: ShellNodeOf<'Stmt'>, text: string): boolean {
  const heredocs = stmt.redirs.filter((redir) => HEREDOC_OPERATORS.has(redir.op));
  if (heredocs.length === 0) return false;
  const inlineEnd = Math.max(
    ...(stmt.cmd === undefined ? [] : [stmt.cmd.range[1]]),
    ...stmt.redirs.map((redir) =>
      HEREDOC_OPERATORS.has(redir.op) ? (redir.word?.range[1] ?? redir.range[1]) : redir.range[1],
    ),
  );
  const lineEnd = text.indexOf('\n', inlineEnd);
  const tail = text.slice(inlineEnd, lineEnd === -1 ? text.length : lineEnd);
  return !/^[ \t]*;?[ \t]*\r?$/u.test(tail);
}

/**
 * The text that replaces `stmtText` (a statement starting at `start`) with
 * the statement inside `if [ -t 0 ]; then … fi`.
 *
 * A statement that starts its own line and spans several is wrapped on lines
 * of its own. Anywhere else no line break goes before the statement: an
 * earlier command on the same line may have opened a here-document, whose
 * body begins at the next line break, so one inserted there would make the
 * rest of the wrapper part of that body. A line break goes before `fi` only
 * when the statement ends with a here-document of its own, whose terminator
 * must stay alone on its line.
 */
function wrapInGuard(
  text: string,
  start: number,
  stmtText: string,
  endsInHeredoc: boolean,
): string {
  const end = start + stmtText.length;
  const closing = text.startsWith('\r\n', end) ? 'fi #' : 'fi';
  const startsLine = /^[ \t]*$/u.test(text.slice(text.lastIndexOf('\n', start - 1) + 1, start));
  if (startsLine && stmtText.includes('\n')) {
    const bodyEnd = endsInHeredoc ? lineBreakOf(text, end) : shellLineBreakOf(text, end);
    return `if [ -t 0 ]; then${shellLineBreakOf(text, start)}${stmtText}${bodyEnd}${closing}`;
  }
  return `if [ -t 0 ]; then ${stmtText}${endsInHeredoc ? lineBreakOf(text, end) : '; '}${closing}`;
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
          additionalCommands: { type: 'array', items: { type: 'string', minLength: 1 } },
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
    const dialect = analysisDialect(sourceCode.dialect);
    const statusNames = new Set(['?']);
    if (dialect === 'bash') statusNames.add('PIPESTATUS');
    if (dialect === 'zsh') {
      statusNames.add('pipestatus');
      statusNames.add('status');
    }
    const readsStatus = (stmt: ShellNode): boolean =>
      someShellNode(stmt, (part) => {
        if (part.type === 'ParamExp') {
          return statusNames.has(part.param?.value ?? '') || (dialect === 'bash' && part.excl);
        }
        return (
          (part.type === 'ArithmExp' || part.type === 'ArithmCmd') &&
          someShellNode(part, (term) => term.type === 'Lit' && statusNames.has(term.value))
        );
      });
    const options = context.options[0];
    // Empty replacements intentionally remove defaults; a set makes overlapping
    // base/additional names one policy without mutating either configured list.
    const commands = new Set([
      ...(options?.commands ?? DEFAULT_COMMANDS),
      ...(options?.additionalCommands ?? []),
    ]);
    // Interactive commands found in the file, checked once every guard is known.
    const candidates: { node: ShellNode; name: string; input: InputSource }[] = [];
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
    const inheritedInput = (node: ShellNode): InputSource => {
      let child: ShellNode = node;
      let input: InputSource = 'stdin';
      for (let parent = sourceCode.getParent(child); parent; parent = sourceCode.getParent(child)) {
        if (parent.type === 'Stmt') {
          const redirected = redirectedInput(parent, sourceCode);
          if (redirected === 'explicit') return 'explicit';
          if (redirected === 'unknown') input = 'unknown';
        }
        // A coprocess body reads the coprocess's own input pipe, never the
        // terminal, so a terminal guard is meaningless there.
        if (parent.type === 'CoprocClause') return 'explicit';
        if (
          parent.type === 'BinaryCmd' &&
          (parent.op === PIPE || parent.op === PIPE_ALL) &&
          parent.y === child
        ) {
          return 'explicit';
        }
        child = parent;
      }
      return input;
    };

    return {
      CallExpr(node) {
        if (isCommandTtyTest(node, sourceCode)) guards.push(node);
        const name = sourceCode.getCommandName(node);
        if (name === null || !commands.has(name)) return;
        const input = name === 'read' ? readInput(node, sourceCode) : 'stdin';
        if (input === 'explicit') return;
        candidates.push({ node, name, input });
      },
      UnaryTest(node) {
        if (isClauseTtyTest(node, sourceCode)) guards.push(node);
      },
      ForClause(node) {
        if (node.select && commands.has('select')) {
          candidates.push({ node, name: 'select', input: 'stdin' });
        }
      },
      'File:exit'() {
        for (const { node, name, input } of candidates) {
          const inherited = inheritedInput(node);
          if ((inherited === 'explicit' && input !== 'terminal') || isGuarded(node)) continue;
          const stmt = sourceCode.getParent(node);
          // A statement that runs in the background cannot be wrapped without
          // changing what is backgrounded, so it gets no suggestion.
          // A statement sharing its here-document's opener line with another
          // command gets none either (see `sharesHeredocOpenerLine`). The TTY
          // test also changes the status visible to expansions in the statement.
          const wrappable =
            input === 'stdin' &&
            inherited === 'stdin' &&
            stmt?.type === 'Stmt' &&
            !stmt.background &&
            !isControlFlowOperand(stmt, sourceCode) &&
            !readsStatus(stmt) &&
            !sharesHeredocOpenerLine(stmt, sourceCode.text);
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
                      const body = wrapInGuard(
                        sourceCode.text,
                        stmt.range[0],
                        sourceCode.text.slice(stmt.range[0], end),
                        stmt.redirs.some((redir) => HEREDOC_OPERATORS.has(redir.op)),
                      );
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
