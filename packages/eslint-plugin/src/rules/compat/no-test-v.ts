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
 *   `[ -n -v ]` do not report. A double-quoted expansion (`"$name"`) is one
 *   operand whatever its value. Any other argument that is not a static word
 *   ends the reading, because it may expand to several arguments or none.
 *
 * The report is on the `[[` test, or on the `-v` word.
 */
import { resolveWordTextAtPosition } from '../../language/word-resolution.js';
import { TsVarSet } from 'sh-ast';
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-analysis';
import type { WrapperSpec } from 'sh-analysis';

import { resolveTransparentWrappers } from '../resolve-transparent-wrappers.js';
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
 * What a double-quoted, non-static argument stands for while reading `test`'s
 * arguments: an operand that is never an operator. A NUL cannot occur in a
 * shell word, so no real argument equals it.
 */
const QUOTED_OPERAND = '\0operand';

/** A shell variable name, optionally with an array subscript. */
const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*(?:\[[^\]]*\])?$/u;

/**
 * The indices of the arguments in `args` that Bash's `test` reads as the
 * `-v` operator. `args` are the static texts after the command name (and
 * without a closing `]`); reading stops at the first `null`.
 */
function variableTestIndices(args: readonly (string | null)[]): number[] {
  const end = args.indexOf(null);
  const argv = (end === -1 ? args : args.slice(0, end)) as readonly string[];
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

    /** The variable name shown in the message for `operand`. */
    function nameOf(operand: ShellNode | undefined): string {
      const text = operand?.type === 'Word' ? resolveWordTextAtPosition(sourceCode, operand) : null;
      return text !== null && VARIABLE_NAME.test(text) ? text : 'name';
    }

    /**
     * The argument `word` gives `test`: its static text; a stand-in operand
     * for a word that is one double-quoted string, which always makes exactly
     * one argument whatever it expands to; or `null` for any other word, which
     * may split into several arguments or none.
     */
    function argumentText(word: ShellNodeOf<'Word'>): string | null {
      const text = resolveWordTextAtPosition(sourceCode, word);
      if (text !== null) return text;
      if (word.parts.length === 1 && word.parts[0].type === 'DblQuoted') {
        return QUOTED_OPERAND;
      }
      return null;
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
        let words = node.args.slice((invoked.chainIndices.at(-1) ?? 0) + 1);
        if (command === '[') {
          const last = words.at(-1);
          if (last === undefined || resolveWordTextAtPosition(sourceCode, last) !== ']') return;
          words = words.slice(0, -1);
        }
        const texts = words.map((word) => argumentText(word));
        for (const index of variableTestIndices(texts)) {
          context.report({
            node: words[index],
            messageId: 'testV',
            data: { ...gate, name: nameOf(words[index + 1]) },
          });
        }
      },
    };
  },
});
