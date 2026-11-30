/**
 * `sh/compat/no-source`: reports the `source` builtin in files that target
 * POSIX sh, where the portable name is the `.` special built-in. Every Bash has
 * `source`, so this is a POSIX-only gate.
 *
 * POSIX section 2.9.1.4 leaves the results of a command named `source`
 * unspecified. dash has no such command: `source ./lib.sh` fails with `source:
 * not found` and status 127, and the file is never read. `bash --posix` and
 * BusyBox ash accept it, so only some POSIX shells show the problem.
 *
 * What is read: a command whose effective name is `source`, outside a branch
 * for one shell (see `./posix-absent-command.ts`).
 *
 * A function named `source` anywhere in the file exempts a call that names it
 * directly, since dash can then run that function; `bash --posix` refuses that
 * definition, which this rule does not judge. This is a name check across the
 * file and does not prove the function exists at the call: execution order, a
 * definition in a branch or subshell, and `unset -f` are not read, so some exempt
 * calls still fail on dash. A call through a wrapper is never exempt, because
 * wrappers such as `command`, `env` and `exec` do not run functions.
 *
 * The diagnostic gives the portable spelling. The edit requires a readable
 * shell file at runtime, which lint cannot establish.
 */
import { definedFunctionNames } from '../../command-harvest/harvest-commands.js';
import { createCompatRule } from './create-compat-rule.js';
import { reachableCommandWord } from './posix-absent-command.js';

/** The message id this rule reports with. @internal */
export type NoSourceMessageId = 'source';

/** The builtin this rule gates. */
const SOURCE = 'source';

/**
 * The `sh/compat/no-source` rule module.
 *
 * @internal
 */
export const noSource = createCompatRule<NoSourceMessageId>({
  name: 'compat/no-source',
  feature: 'sourceCommand',
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow the `source` builtin when the target shell is POSIX sh',
    },
    messages: {
      source:
        '`source` is not part of {{target}}. dash fails with `source: not found` and the file is never read. To execute a readable shell file, use the `.` special built-in with a path that contains a slash, for example `. ./lib.sh`. An unreadable file can end the script.',
    },
  },
  create(context, gate) {
    const { sourceCode } = context;
    const fileDefinesSource = definedFunctionNames(sourceCode).has(SOURCE);
    const reachableWord = reachableCommandWord(context, SOURCE);
    return {
      CallExpr(node) {
        const word = reachableWord(node);
        if (word === undefined) return;
        // Only a name written directly can run a function: a wrapper skips it.
        if (fileDefinesSource && sourceCode.getCommandName(node) === SOURCE) return;
        context.report({
          node: word,
          messageId: 'source',
          data: { target: gate.target },
        });
      },
    };
  },
});
