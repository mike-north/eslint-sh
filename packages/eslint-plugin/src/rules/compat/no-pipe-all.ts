/**
 * `sh/compat/no-pipe-all`: reports the `|&` pipe, shorthand for `2>&1 |`, in
 * files whose target shell lacks it, that is, Bash older than 4.0 (macOS's
 * stock `/bin/bash` is 3.2) and POSIX sh.
 *
 * Bash 3.2 rejects `|&` as a syntax error, so the whole script fails to run.
 * The portable spelling is `cmd 2>&1 | other`. The Bash manual defines `|&`
 * as that implicit `2>&1`, applied after any redirections the left-hand
 * command writes, so writing `2>&1` just before the `|` is exactly
 * equivalent. The rule offers that rewrite as a suggestion.
 *
 * What is read: a pipeline (`BinaryCmd`) whose operator is `|&`. A plain `|`,
 * `||`, `&&`, a background `&`, and any of these inside quotes are other
 * syntax and are not reported. The report is on the `|&` operator.
 */
import { PipeAll } from 'sh-ast';
import { createCompatRule } from './create-compat-rule.js';
import { operatorRange } from './operator-range.js';

/**
 * Message ids this rule reports with: `pipeAll` for the report and
 * `useStderrRedirect` for its suggestion.
 *
 * @internal
 */
export type NoPipeAllMessageId = 'pipeAll' | 'useStderrRedirect';

/**
 * The `sh/compat/no-pipe-all` rule module.
 *
 * @internal
 */
export const noPipeAll = createCompatRule<NoPipeAllMessageId>({
  name: 'compat/no-pipe-all',
  feature: 'pipeAll',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    docs: {
      description: 'Disallow the `|&` pipe when the target shell lacks it',
    },
    messages: {
      pipeAll:
        '`|&` needs {{required}}, but this file must support {{target}}. Write `cmd 2>&1 | other` instead.',
      useStderrRedirect: 'Replace `|&` with `2>&1 |`.',
    },
  },
  create(context, gate) {
    const { sourceCode } = context;
    return {
      BinaryCmd(node) {
        if (node.op !== PipeAll) return;
        const range = operatorRange(sourceCode, node, '|&');
        if (range === undefined) {
          context.report({ node, messageId: 'pipeAll', data: { ...gate } });
          return;
        }
        const [start, end] = range;
        // `cmd|&other` has no space before the operator, and `2>&1` must not
        // join the command's last word.
        const before = sourceCode.text[start - 1];
        const separator = before === ' ' || before === '\t' ? '' : ' ';
        context.report({
          loc: { start: sourceCode.getLocFromIndex(start), end: sourceCode.getLocFromIndex(end) },
          messageId: 'pipeAll',
          data: { ...gate },
          suggest: [
            {
              messageId: 'useStderrRedirect',
              fix: (fixer) => fixer.replaceTextRange(range, `${separator}2>&1 |`),
            },
          ],
        });
      },
    };
  },
});
