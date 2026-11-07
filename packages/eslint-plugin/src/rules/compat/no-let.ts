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
 * `./posix-absent-command.ts`).
 *
 * A function named `let` anywhere in the file exempts a call that names it
 * directly, since dash can then run that function. This is a name check across
 * the file and does not prove the function exists at the call: execution order,
 * a definition in a branch or subshell, and `unset -f` are not read, so some
 * exempt calls still fail on dash. A call through a wrapper is never exempt,
 * because wrappers such as `command`, `env` and `exec` do not run functions.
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
    const fileDefinesLet = definedFunctionNames(sourceCode).has(LET);
    const reachableWord = reachableCommandWord(context, LET);
    return {
      CallExpr(node) {
        const word = reachableWord(node);
        if (word === undefined) return;
        // Only a name written directly can run a function: a wrapper skips it.
        if (fileDefinesLet && sourceCode.getCommandName(node) === LET) return;
        context.report({ node: word, messageId: 'let', data: { target: gate.target } });
      },
    };
  },
});
