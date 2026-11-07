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
 * The suggestion replaces the word with `.` only where the two read the same
 * file with the same effect, apart from a file that cannot be read: `.` then
 * ends the script on a POSIX shell, so a `|| fallback` never runs, and the
 * suggestion's text says so. The conditions are:
 *
 * - The command is written directly, with no wrapper.
 * - It has no leading `VAR=value`. Such an assignment persists after `.` on a
 *   POSIX shell, while Bash outside POSIX mode scopes it to the `source`
 *   command.
 * - It has exactly one operand. `.` takes one in POSIX, and dash ignores any
 *   others where `source` would set the positional parameters.
 * - The operand has a literal `/`. A name without one makes `.` search `PATH`.
 */
import { definedFunctionNames } from '../../command-harvest/harvest-commands.js';
import type { ShellSourceCode } from '../../language/shell-source-code.js';
import type { ShellNode, ShellNodeOf } from '../../language/syntax-view.js';
import { childNodes } from '../../language/syntax-view.js';
import { createCompatRule } from './create-compat-rule.js';
import { reachableCommandWord } from './posix-absent-command.js';

/**
 * Message ids this rule reports with: `source` for the report and `useDot` for
 * its suggestion.
 *
 * @internal
 */
export type NoSourceMessageId = 'source' | 'useDot';

/** The builtin this rule gates. */
const SOURCE = 'source';

/**
 * Whether `word` holds a `/` that no expansion can remove: in unquoted or
 * quoted literal text, whatever its other parts expand to. A `/` inside an
 * expansion (`${x%/*}`, `$(pwd)`) does not count, so the walk stops at anything
 * that is not literal text or a double-quoted group.
 */
function hasLiteralSlash(word: ShellNode): boolean {
  return childNodes(word).some((part) => {
    if (part.type === 'Lit' || part.type === 'SglQuoted') return part.value.includes('/');
    return part.type === 'DblQuoted' && hasLiteralSlash(part);
  });
}

/** Whether `.` is an exact replacement for this `source` command (see the module comment). */
function dotIsEquivalent(sourceCode: ShellSourceCode, node: ShellNodeOf<'CallExpr'>): boolean {
  if (sourceCode.getCommandName(node) !== SOURCE) return false;
  if (node.assigns.length > 0 || node.args.length !== 2) return false;
  return hasLiteralSlash(node.args[1]);
}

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
    hasSuggestions: true,
    docs: {
      description: 'Disallow the `source` builtin when the target shell is POSIX sh',
    },
    messages: {
      source:
        '`source` is not part of {{target}}. dash fails with `source: not found` and the file is never read. Use the `.` special built-in with a path that contains a slash, for example `. ./lib.sh`.',
      useDot: 'Replace `source` with `.`, which ends the script if the file is missing.',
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
          suggest: dotIsEquivalent(sourceCode, node)
            ? [{ messageId: 'useDot', fix: (fixer) => fixer.replaceText(word, '.') }]
            : [],
        });
      },
    };
  },
});
