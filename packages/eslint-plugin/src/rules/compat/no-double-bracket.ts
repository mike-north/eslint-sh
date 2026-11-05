/**
 * `sh/compat/no-double-bracket`: reports `[[ … ]]` in files that target POSIX
 * sh. Every Bash has it, so this is a POSIX-only gate.
 *
 * POSIX section 2.4 leaves the results of `[[` and `]]` unspecified. dash does
 * not treat `[[` as a word of its grammar: it looks up a command by that name
 * and fails with `[[: not found` and status 127. Under `set -e` a bare test
 * stops the script, and in an `if` condition the failure is silent in effect:
 * dash takes the `else` branch. `bash --posix` and BusyBox ash accept it, so
 * only some POSIX shells show the problem.
 *
 * What is read: a command whose effective name is `[[`, because the POSIX
 * parser has no conditional clause, outside a branch for one shell (see
 * `./posix-absent-command.ts`). The expression is not interpreted, and
 * the parser ends the command at `&&` or `||`, so one finding is reported per
 * `[[`, on that word. A `[[` the parser cannot read as a command (`=~` with a
 * parenthesis, `[[ ( a ) ]]`) is a parse error and never reaches this rule.
 *
 * No suggestion: `[` splits and globs its unquoted operands and `==` and `=~`
 * have no `[` spelling, so no rewrite keeps the behaviour in general.
 */
import { createCompatRule } from './create-compat-rule.js';
import { reachableCommandWord } from './posix-absent-command.js';

/**
 * Message ids this rule reports with.
 *
 * @internal
 */
export type NoDoubleBracketMessageId = 'doubleBracket';

/**
 * The `sh/compat/no-double-bracket` rule module.
 *
 * @internal
 */
export const noDoubleBracket = createCompatRule<NoDoubleBracketMessageId>({
  name: 'compat/no-double-bracket',
  feature: 'doubleBracket',
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow `[[ … ]]` when the target shell is POSIX sh',
    },
    messages: {
      doubleBracket:
        '`[[` is not part of {{target}}. dash fails with `[[: not found`, and an `if` on it takes its `else` branch. Use `[ … ]` for tests and `case` for pattern matching.',
    },
  },
  create(context, gate) {
    const reachableWord = reachableCommandWord(context, '[[');
    return {
      CallExpr(node) {
        const word = reachableWord(node);
        if (word === undefined) return;
        context.report({ node: word, messageId: 'doubleBracket', data: { target: gate.target } });
      },
    };
  },
});
