/**
 * `sh/compat/no-case-fallthrough`: reports the `case` terminators `;&` (run
 * the next branch without testing its pattern) and `;;&` (go on testing the
 * next patterns) in files whose target shell lacks them, that is, Bash older
 * than 4.0 (macOS's stock `/bin/bash` is 3.2) and POSIX sh.
 *
 * Bash 3.2 rejects both as a syntax error, so the whole script fails to run.
 * POSIX.1-2024 adds `;&`, but dash 0.5.12 still rejects it, so a POSIX
 * target is treated as lacking it. The message suggests the portable
 * rewrite: for `;&`, repeat the next branch's commands at the end of this
 * one and end it with `;;`; for `;;&`, move the patterns after this branch
 * into a second `case` statement.
 *
 * What is read: a `case` branch (`CaseItem`) whose terminator is `;&` or
 * `;;&`. The usual `;;`, and these characters inside quotes or a pattern,
 * are not reported. The report is on the terminator.
 */
import { Fallthrough, Resume } from 'sh-ast';
import { createCompatRule } from './create-compat-rule.js';
import { operatorRange } from './operator-range.js';

/**
 * Message ids this rule reports with.
 *
 * @internal
 */
export type NoCaseFallthroughMessageId = 'fallthrough' | 'resume';

/** Each terminator's message and spelling. */
const TERMINATORS: ReadonlyMap<
  number,
  { readonly messageId: NoCaseFallthroughMessageId; readonly text: string }
> = new Map([
  [Fallthrough, { messageId: 'fallthrough', text: ';&' }],
  [Resume, { messageId: 'resume', text: ';;&' }],
]);

/**
 * The `sh/compat/no-case-fallthrough` rule module.
 *
 * @internal
 */
export const noCaseFallthrough = createCompatRule<NoCaseFallthroughMessageId>({
  name: 'compat/no-case-fallthrough',
  feature: 'caseFallthrough',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow the `case` terminators `;&` and `;;&` when the target shell lacks them',
    },
    messages: {
      fallthrough:
        "`;&` needs {{required}}, but this file must support {{target}}. Repeat the next branch's commands at the end of this branch and end it with `;;` instead.",
      resume:
        '`;;&` needs {{required}}, but this file must support {{target}}. End this branch with `;;` and test the patterns that follow it in a second `case` statement instead.',
    },
  },
  create(context, gate) {
    const { sourceCode } = context;
    return {
      CaseItem(node) {
        const terminator = TERMINATORS.get(node.op);
        if (terminator === undefined) return;
        const range = operatorRange(sourceCode, node, terminator.text);
        if (range === undefined) {
          context.report({ node, messageId: terminator.messageId, data: { ...gate } });
          return;
        }
        context.report({
          loc: {
            start: sourceCode.getLocFromIndex(range[0]),
            end: sourceCode.getLocFromIndex(range[1]),
          },
          messageId: terminator.messageId,
          data: { ...gate },
        });
      },
    };
  },
});
