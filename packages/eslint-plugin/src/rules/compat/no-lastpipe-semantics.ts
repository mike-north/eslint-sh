/**
 * `sh/compat/no-lastpipe-semantics`: reports `shopt -s lastpipe` in files
 * whose target shell lacks the `lastpipe` option, that is, Bash older than 4.2
 * (macOS's stock `/bin/bash` is 3.2) and POSIX sh.
 *
 * Bash 3.2 has no such option: `shopt` fails with "invalid shell option name"
 * and the last command of every pipeline keeps running in a subshell, so a
 * script that relied on `cmd | while read …; do total=…; done` leaving
 * `total` set in the current shell silently loses the assignment. The message
 * suggests the portable alternative: feed the loop with process substitution
 * (`done < <(cmd)`), which keeps the loop in the current shell on every Bash
 * that has it. A POSIX target has no process substitution, so its message
 * suggests a temporary file or here-document instead.
 *
 * What is read: a `shopt` command (after transparent wrappers such as
 * `builtin`) whose option words, up to the first operand, include `-s`
 * (possibly inside a cluster such as `-sq`) and which names `lastpipe` as an
 * operand. `shopt -u lastpipe` turns the option off (so does a `-u` beside the
 * `-s`), `shopt -o` names `set -o` options, and a `lastpipe` that is not a static word cannot be read, so none
 * of those reports.
 */
import { createCompatRule } from './create-compat-rule.js';
import { shoptEnableVisitor } from './shopt-options.js';

/**
 * Message ids this rule reports with.
 *
 * @internal
 */
export type NoLastpipeSemanticsMessageId = 'lastpipe' | 'lastpipePosix';

/** The `shopt` option this rule gates. */
const LASTPIPE = 'lastpipe';

/**
 * The `sh/compat/no-lastpipe-semantics` rule module.
 *
 * @internal
 */
export const noLastpipeSemantics = createCompatRule<NoLastpipeSemanticsMessageId>({
  name: 'compat/no-lastpipe-semantics',
  feature: 'lastpipe',
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow `shopt -s lastpipe` when the target shell lacks the option',
    },
    messages: {
      lastpipe:
        '`shopt -s lastpipe` needs {{required}}, but this file must support {{target}}. Keep the loop in the current shell by feeding it with process substitution instead, for example `while read -r line; do …; done < <(cmd)`.',
      lastpipePosix:
        '`shopt -s lastpipe` needs {{required}}, but this file must support {{target}}. Process substitution is not POSIX either; keep the loop in the current shell by writing the output to a temporary file and reading that, for example `cmd > "$tmp"` then `while read -r line; do …; done < "$tmp"`, or by feeding the loop a here-document.',
    },
  },
  create(context, gate) {
    const { sourceCode } = context;
    // Process substitution is a Bash feature, so a POSIX target gets advice
    // that uses only POSIX constructs.
    const messageId = sourceCode.dialect === 'posix' ? 'lastpipePosix' : 'lastpipe';
    return shoptEnableVisitor(context, LASTPIPE, (word) => {
      context.report({ node: word, messageId, data: { ...gate } });
    });
  },
});
