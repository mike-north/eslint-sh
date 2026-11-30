/**
 * `sh/compat/no-test-v`: reports the `-v name` test (`[[ -v x ]]`,
 * `test -v x`, `[ -v x ]`) in files whose target shell lacks it, that is,
 * Bash older than 4.2 (macOS's stock `/bin/bash` is 3.2) and POSIX sh.
 *
 * In Bash 4.1 and older, `[[ -v x ]]` is a syntax error, so the whole script
 * fails to parse, and `test -v x` fails with "unary operator expected". The
 * message suggests the portable alternative, `[ -n "${x+set}" ]`, which is
 * true exactly when `x` is set (even to the empty string) and is safe under
 * `set -u`.
 *
 * What is read:
 *
 * - inside `[[ … ]]`, the parser's `-v` unary test node;
 * - for `test` and `[` (after transparent wrappers such as `builtin`), the
 *   arguments, read the way Bash's `test` reads them: with two arguments a
 *   leading `-v` is the operator; with three, the middle one is a binary
 *   operator if it can be one, and `! -v name` negates the test; with four,
 *   `! …` and `( … )` peel off; anything longer goes through `test`'s own
 *   precedence parser, where `-v` is the operator only where a primary is
 *   expected and another argument follows it. So `[ "$x" = -v ]` and
 *   `[ -n -v ]` do not report. The analyzer supplies field counts. A single field can still be an operator.
 *   The rule checks literal -v words whose role is known across the possible
 *   argument texts.
 *
 * The report is on the `[[` test, or on the `-v` word.
 */
import {
  describeWordAtPosition,
  isSingleField,
  resolveWordTextAtPosition,
} from '../../language/word-resolution.js';
import { TsVarSet } from 'sh-ast';
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-analysis';
import type { WordFacts, WrapperSpec } from 'sh-analysis';

import { resolveTransparentWrappers } from '../resolve-transparent-wrappers.js';
import type { ShellSourceCode } from '../../language/shell-source-code.js';
import { someShellNode } from '../../language/syntax-view.js';
import type { ShellNode, ShellNodeOf } from '../../language/syntax-view.js';
import { BUILTIN_WRAPPER } from '../transparent-wrappers.js';
import { createCompatRule } from './create-compat-rule.js';

/**
 * Message ids this rule reports with.
 *
 * @internal
 */
export type NoTestVMessageId = 'testV';

/**
 * The wrappers followed to find the `test` command: `sh-analysis`'s
 * defaults (which include `command`) plus Bash's `builtin`.
 */
const TRANSPARENT_WRAPPERS: readonly WrapperSpec[] = [
  ...DEFAULT_TRANSPARENT_WRAPPERS,
  BUILTIN_WRAPPER,
];

/** The commands that are Bash's `test` builtin. */
const TEST_COMMANDS: ReadonlySet<string> = new Set(['test', '[']);

/** Bash's `test` binary operators (`test_binop`), without `-a` and `-o`. */
const BINARY_OPERATORS: ReadonlySet<string> = new Set([
  '=',
  '==',
  '!=',
  '<',
  '>',
  '-eq',
  '-ne',
  '-lt',
  '-le',
  '-gt',
  '-ge',
  '-nt',
  '-ot',
  '-ef',
]);

/** Bash's `test` unary operators (`test_unop`). */
const UNARY_OPERATORS: ReadonlySet<string> = new Set([
  '-a',
  '-b',
  '-c',
  '-d',
  '-e',
  '-f',
  '-g',
  '-h',
  '-k',
  '-n',
  '-o',
  '-p',
  '-r',
  '-s',
  '-t',
  '-u',
  '-v',
  '-w',
  '-x',
  '-z',
  '-G',
  '-L',
  '-O',
  '-S',
  '-N',
  '-R',
]);

/**
 * Representative text for every non-operator. A NUL cannot occur in argv.
 */
const STRING_OPERAND = '\0operand';

/** Every spelling whose role is different from an ordinary string operand. */
const TEST_OPERATORS = new Set([...UNARY_OPERATORS, ...BINARY_OPERATORS, '!', '(', ')']);

/** An exact quoted expansion of the positional argument list. */
function quotedPositionals(word: ShellNodeOf<'Word'>): boolean {
  const [quote] = word.parts;
  if (word.parts.length !== 1 || quote.type !== 'DblQuoted' || quote.dollar) return false;
  const [part] = quote.parts;
  return (
    quote.parts.length === 1 &&
    part.type === 'ParamExp' &&
    part.param?.value === '@' &&
    !part.length &&
    !part.excl &&
    part.exp === undefined &&
    part.index === undefined &&
    part.slice === undefined &&
    part.repl === undefined
  );
}

/** Commands reached after a plain top-level `set --` and before any opaque statement. */
function callsWithEmptyPositionals(source: ShellSourceCode): WeakSet<ShellNodeOf<'CallExpr'>> {
  const calls = new WeakSet<ShellNodeOf<'CallExpr'>>();
  let empty = false;
  for (const stmt of source.ast.stmts) {
    const { cmd } = stmt;
    if (
      cmd?.type !== 'CallExpr' ||
      stmt.background ||
      stmt.coprocess ||
      stmt.disown ||
      stmt.negated ||
      stmt.redirs.length !== 0 ||
      someShellNode(cmd, (part) => part.type === 'CmdSubst' && (part.tempfile || part.replyvar))
    )
      break;
    if (empty) calls.add(cmd);
    if (cmd.args.length === 0) continue;
    const command = source.getCommandName(cmd);
    if (command === 'set') {
      empty =
        cmd.assigns.length === 0 &&
        cmd.args.length === 2 &&
        resolveWordTextAtPosition(source, cmd.args[1]) === '--';
    } else if (command === null || !['unset', 'test', '[', 'printf', ':'].includes(command)) break;
  }
  return calls;
}

/** Text alternatives relevant to test's grammar for a proven single field. */
function testArgumentChoices(word: ShellNodeOf<'Word'>, facts: WordFacts): readonly string[] {
  if (facts.resolution.static) return [facts.resolution.text];
  const [part] = word.parts;
  // An isolated locale-sensitive Unicode escape in ANSI-C quotes cannot
  // spell any of test's ASCII operators, even if the shell emits an escape.
  if (
    word.parts.length === 1 &&
    part.type === 'SglQuoted' &&
    part.dollar &&
    facts.features.length === 1 &&
    facts.features[0] === 'locale' &&
    /^\\(?:u[0-9a-f]{1,4}|U[0-9a-f]{1,8})$/iu.test(part.value)
  ) {
    return [STRING_OPERAND];
  }
  return [
    STRING_OPERAND,
    ...[...TEST_OPERATORS].filter(
      (operator) =>
        operator.length >= facts.knownPrefix.length + facts.knownSuffix.length &&
        operator.startsWith(facts.knownPrefix) &&
        operator.endsWith(facts.knownSuffix),
    ),
  ];
}

/** Reports only literal -v words that are operators across all compatible argument shapes. */
function definiteVariableTests(
  words: readonly { word: ShellNodeOf<'Word'>; facts: WordFacts }[],
): number[] {
  if (!words.every(({ facts }) => isSingleField(facts))) return [];
  const choices = words.map(({ word, facts }) => testArgumentChoices(word, facts));
  const argv = choices.map(([first]) => first);
  let definite = variableTestIndices(argv);
  if (definite.length === 0) return definite;
  // The short arity rules inspect the whole list. In a longer expression,
  // a unary operator's role is settled once its operand has been read.
  let end = argv.length <= 4 ? argv.length : (definite.at(-1) ?? 0) + 2;
  let combinations = 1;
  for (let index = 0; index < end; index++) {
    combinations *= choices[index].length;
    if (combinations <= 256) continue;
    if (argv.length <= 4) return [];
    definite = definite.filter((candidate) => candidate + 1 < index);
    if (definite.length === 0) return definite;
    end = (definite.at(-1) ?? 0) + 2;
    break;
  }
  const uncertain = choices
    .slice(0, end)
    .flatMap((options, index) => (options.length > 1 ? [{ options, index }] : []));
  function consider(position: number): void {
    const entry = uncertain.at(position);
    if (entry === undefined) {
      const indices = variableTestIndices(argv);
      definite = definite.filter((index) => indices.includes(index));
      return;
    }
    for (const option of entry.options) {
      if (definite.length === 0) return;
      argv[entry.index] = option;
      consider(position + 1);
    }
  }
  consider(0);
  return definite;
}

/** A shell variable name, optionally with an array subscript. */
const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*(?:\[[^\]]*\])?$/u;

/**
 * The indices of the arguments in `args` that Bash's `test` reads as the
 * `-v` operator. `args` are the static texts after the command name (and
 * without a closing `]`).
 */
function variableTestIndices(argv: readonly string[]): number[] {
  const found: number[] = [];

  /** `test`'s two-argument rule, at offset `at`. */
  function twoArguments(at: number): void {
    if (argv[at] === '-v') found.push(at);
  }

  /** `test`'s three-argument rule, at offset `at`. */
  function threeArguments(at: number): boolean {
    const middle = argv[at + 1];
    if (BINARY_OPERATORS.has(middle) || middle === '-a' || middle === '-o') return true;
    if (argv[at] === '!') {
      twoArguments(at + 1);
      return true;
    }
    return argv[at] === '(' && argv[at + 2] === ')';
  }

  /** `test`'s precedence parser over every argument (`expr` in Bash's test.c). */
  function expression(): void {
    let pos = 0;
    const term = (): void => {
      if (pos >= argv.length) return;
      const word = argv[pos];
      if (word === '!') {
        // A run of negations applies to the one term after it; consume them in a loop.
        while (argv[pos] === '!') pos++;
        term();
        return;
      }
      if (word === '(') {
        pos++;
        or();
        if (argv[pos] === ')') pos++;
        return;
      }
      if (pos + 3 <= argv.length && BINARY_OPERATORS.has(argv[pos + 1])) {
        pos += 3;
        return;
      }
      if (UNARY_OPERATORS.has(word) && pos + 1 < argv.length) {
        if (word === '-v') found.push(pos);
        pos += 2;
        return;
      }
      pos++;
    };
    const and = (): void => {
      term();
      while (argv[pos] === '-a') {
        pos++;
        term();
      }
    };
    const or = (): void => {
      and();
      while (argv[pos] === '-o') {
        pos++;
        and();
      }
    };
    while (pos < argv.length) {
      const before = pos;
      or();
      if (pos === before) pos++;
    }
  }

  switch (argv.length) {
    case 0:
    case 1:
      break;
    case 2:
      if (argv[0] !== '!') twoArguments(0);
      break;
    case 3:
      if (!threeArguments(0)) expression();
      break;
    case 4:
      if (argv[0] === '!') {
        if (!threeArguments(1)) expression();
      } else if (argv[0] === '(' && argv[3] === ')') {
        if (argv[1] !== '!') twoArguments(1);
      } else {
        expression();
      }
      break;
    default:
      expression();
  }
  return found;
}

/**
 * The `sh/compat/no-test-v` rule module.
 *
 * @internal
 */
export const noTestV = createCompatRule<NoTestVMessageId>({
  name: 'compat/no-test-v',
  feature: 'testVariableSet',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow the `-v name` test (`[[ -v x ]]`, `test -v x`) when the target shell lacks it',
    },
    messages: {
      testV:
        '`-v {{name}}` needs {{required}}, but this file must support {{target}}. Test whether the variable is set with `[ -n "${{{name}}+set}" ]` instead.',
    },
  },
  create(context, gate) {
    const { sourceCode } = context;
    const transparentWrappers = resolveTransparentWrappers(context, TRANSPARENT_WRAPPERS);
    let emptyPositionals: WeakSet<ShellNodeOf<'CallExpr'>> | undefined;

    /** The variable name shown in the message for `operand`. */
    function nameOf(operand: ShellNode | undefined): string {
      const text = operand?.type === 'Word' ? resolveWordTextAtPosition(sourceCode, operand) : null;
      return text !== null && VARIABLE_NAME.test(text) ? text : 'name';
    }

    return {
      UnaryTest(node) {
        if (node.op !== TsVarSet) return;
        context.report({
          node,
          messageId: 'testV',
          data: { ...gate, name: nameOf(node.x) },
        });
      },
      CallExpr(node) {
        const invoked = sourceCode.resolveInvokedCommand(node, {
          transparentWrappers,
        });
        if (invoked?.effective.static !== true) return;
        const command = invoked.effective.text;
        if (!TEST_COMMANDS.has(command)) return;
        // `chainIndices` index `node.args` directly, so slice before filtering.
        const args = node.args.slice((invoked.chainIndices.at(-1) ?? 0) + 1);
        const omitPositionals =
          args.some(quotedPositionals) &&
          (emptyPositionals ??= callsWithEmptyPositionals(sourceCode)).has(node);
        let words = args
          .filter((word) => !omitPositionals || !quotedPositionals(word))
          .map((word) => ({ word, facts: describeWordAtPosition(sourceCode, word) }))
          .filter(({ facts }) => facts.fields.max !== 0);
        if (command === '[') {
          const last = words.at(-1);
          if (last?.facts.resolution.static !== true || last.facts.resolution.text !== ']') return;
          words = words.slice(0, -1);
        }
        for (const index of definiteVariableTests(words)) {
          context.report({
            node: words[index].word,
            messageId: 'testV',
            data: { ...gate, name: nameOf(words[index + 1]?.word) },
          });
        }
      },
    };
  },
});
