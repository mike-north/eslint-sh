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
 * that has it.
 *
 * What is read: a `shopt` command (after transparent wrappers such as
 * `builtin`) whose option words, up to the first operand, include `-s`
 * (possibly inside a cluster such as `-sq`) and which names `lastpipe` as an
 * operand. `shopt -u lastpipe` turns the option off (so does a `-u` beside the
 * `-s`), `shopt -o` names `set -o` options, and a `lastpipe` that is not a static word cannot be read, so none
 * of those reports.
 */
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-ast/analyze';
import type { WrapperSpec } from 'sh-ast/analyze';
import { isShellNode } from '../../language/syntax-view.js';
import { BUILTIN_WRAPPER } from '../transparent-wrappers.js';
import { createCompatRule } from './create-compat-rule.js';

/**
 * Message ids this rule reports with.
 *
 * @internal
 */
export type NoLastpipeSemanticsMessageId = 'lastpipe';

/**
 * The wrappers followed to find the `shopt` command: `sh-ast/analyze`'s
 * defaults (which include `command`) plus Bash's `builtin`.
 */
const TRANSPARENT_WRAPPERS: readonly WrapperSpec[] = [
  ...DEFAULT_TRANSPARENT_WRAPPERS,
  BUILTIN_WRAPPER,
];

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
        '`shopt -s lastpipe` needs {{required}}, but this file targets {{target}}. Keep the loop in the current shell by feeding it with process substitution instead, for example `while read -r line; do …; done < <(cmd)`.',
    },
  },
  create(context, gate) {
    const { sourceCode } = context;
    return {
      CallExpr(node) {
        const invoked = sourceCode.resolveInvokedCommand(node, {
          transparentWrappers: TRANSPARENT_WRAPPERS,
        });
        if (invoked?.effective.static !== true || invoked.effective.text !== 'shopt') return;
        // `chainIndices` index `node.args` directly, so slice before filtering.
        const args: readonly unknown[] = Array.isArray(node.args) ? node.args : [];
        const words = args.slice((invoked.chainIndices.at(-1) ?? 0) + 1).filter(isShellNode);

        let enables = false;
        let disables = false;
        let namesShellOptions = false;
        let index = 0;
        for (; index < words.length; index++) {
          const text = sourceCode.resolveWordText(words[index]);
          if (text === null || !/^-./u.test(text)) break;
          if (text === '--') {
            index++;
            break;
          }
          enables ||= text.includes('s');
          disables ||= text.includes('u');
          namesShellOptions ||= text.includes('o');
        }
        if (!enables || disables || namesShellOptions) return;

        for (const word of words.slice(index)) {
          if (sourceCode.resolveWordText(word) === LASTPIPE) {
            context.report({ node: word, messageId: 'lastpipe', data: { ...gate } });
          }
        }
      },
    };
  },
});
