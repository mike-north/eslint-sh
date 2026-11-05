/**
 * `sh/compat/no-coproc`: reports the `coproc` reserved word (a coprocess:
 * a background command with a pipe pair to the shell) in files whose target
 * shell lacks it, that is, Bash older than 4.0 (macOS's stock `/bin/bash` is
 * 3.2) and POSIX sh.
 *
 * Bash 3.2 does not know the word, so `coproc cat` runs an external command
 * named `coproc` and fails with `command not found`. The message suggests the
 * portable alternative: a named pipe made with `mkfifo`, with the producer
 * started in the background.
 *
 * What is read: Bash's `CoprocClause`. Under `dialect: "posix"` the parser
 * has no such clause and reads `coproc cat` as an ordinary command, so a
 * command whose name is `coproc` is reported too.
 */
import { createCompatRule } from './create-compat-rule.js';

/**
 * Message ids this rule reports with.
 *
 * @internal
 */
export type NoCoprocMessageId = 'coproc';

/**
 * The `sh/compat/no-coproc` rule module.
 *
 * @internal
 */
export const noCoproc = createCompatRule<NoCoprocMessageId>({
  name: 'compat/no-coproc',
  feature: 'coproc',
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow the `coproc` reserved word when the target shell lacks it',
    },
    messages: {
      coproc:
        '`coproc` needs {{required}}, but this file must support {{target}}. Use a named pipe instead: create it with `mkfifo`, start the coprocess in the background reading or writing the pipe, and open the pipe from the script.',
    },
  },
  create(context, gate) {
    const { sourceCode } = context;
    return {
      CoprocClause(node) {
        context.report({ node, messageId: 'coproc', data: { ...gate } });
      },
      CallExpr(node) {
        if (sourceCode.getCommandName(node) === 'coproc') {
          context.report({ node, messageId: 'coproc', data: { ...gate } });
        }
      },
    };
  },
});
