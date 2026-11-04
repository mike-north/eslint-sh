/**
 * `sh/compat/no-let`: reports the `let` builtin in files that target POSIX sh.
 * Every Bash has it, so this is a POSIX-only gate.
 *
 * POSIX section 2.9.1.4 leaves the results of a command named `let`
 * unspecified. dash has no such command: `let n=1+2` fails with `let: not
 * found` and status 127, and `n` stays unset. `bash --posix` and BusyBox ash
 * accept it, so only some POSIX shells show the problem.
 *
 * What is read: a command whose effective name is `let`, because the POSIX
 * parser has no `let` clause, outside a branch for one shell (see
 * `./posix-absent-command.ts`). A file that defines its own `let` function is
 * exempt, since dash then runs that function and nothing fails.
 *
 * No suggestion: `let` sets its exit status from the value of its last
 * expression, which `n=$((1 + 2))` does not, so the rewrite can change what
 * `set -e` or an `if` sees.
 */
import { definedFunctionNames } from '../../command-harvest/harvest-commands.js';
import { createCompatRule } from './create-compat-rule.js';
import { reachableCommandWord } from './posix-absent-command.js';

/**
 * Message ids this rule reports with.
 *
 * @internal
 */
export type NoLetMessageId = 'let';

/** The builtin this rule gates. */
const LET = 'let';

/**
 * The `sh/compat/no-let` rule module.
 *
 * @internal
 */
export const noLet = createCompatRule<NoLetMessageId>({
  name: 'compat/no-let',
  feature: 'letCommand',
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow the `let` builtin when the target shell is POSIX sh',
    },
    messages: {
      let: '`let` is not part of {{target}}. dash fails with `let: not found` and the assignment never happens. Use arithmetic expansion instead, for example `n=$((1 + 2))`.',
    },
  },
  create(context, gate) {
    const { sourceCode } = context;
    if (definedFunctionNames(sourceCode).has(LET)) return {};
    return {
      CallExpr(node) {
        const word = reachableCommandWord(sourceCode, node, LET);
        if (word === undefined) return;
        context.report({ node: word, messageId: 'let', data: { target: gate.target } });
      },
    };
  },
});
