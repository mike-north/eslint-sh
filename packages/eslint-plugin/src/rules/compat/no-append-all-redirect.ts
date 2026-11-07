/**
 * `sh/compat/no-append-all-redirect`: reports the `&>>` redirection, which
 * appends both stdout and stderr to a file, in files whose target shell
 * lacks it, that is, Bash older than 4.0 (macOS's stock `/bin/bash` is 3.2)
 * and POSIX sh.
 *
 * Bash 3.2 rejects `&>>` as a syntax error, so the whole script fails to
 * run. POSIX sh reads `cmd &>> file` as `cmd &` (run in the background)
 * followed by an empty command that appends nothing to `file`. The portable
 * spelling is `>> file 2>&1`, which the Bash manual defines `&>>` to mean.
 *
 * The rule offers that rewrite as a suggestion: the operator becomes `>>`
 * and ` 2>&1` follows the target word, so the redirection keeps its place
 * among the command's other redirections.
 *
 * What is read: a `Redirect` whose operator is `&>>`. The two-way `&>` and
 * the plain `>>`, `>&` and `2>&1` are different operators and are not
 * reported, and neither is any of them inside quotes. The report is on the
 * whole redirection.
 */
import { AppAll } from 'sh-ast';
import { createCompatRule } from './create-compat-rule.js';

/**
 * Message ids this rule reports with: `appendAll` for the report and
 * `useAppendRedirects` for its suggestion.
 *
 * @internal
 */
export type NoAppendAllRedirectMessageId = 'appendAll' | 'useAppendRedirects';

/** The operator as written. */
const OPERATOR = '&>>';

/**
 * The `sh/compat/no-append-all-redirect` rule module.
 *
 * @internal
 */
export const noAppendAllRedirect = createCompatRule<NoAppendAllRedirectMessageId>({
  name: 'compat/no-append-all-redirect',
  feature: 'appendAllRedirect',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    docs: {
      description: 'Disallow the `&>>` redirection when the target shell lacks it',
    },
    messages: {
      appendAll:
        '`&>>` needs {{required}}, but this file must support {{target}}. Append both streams with `>> file 2>&1` instead.',
      useAppendRedirects: 'Replace `&>> {{file}}` with `>> {{file}} 2>&1`.',
    },
  },
  create(context, gate) {
    const { sourceCode } = context;
    return {
      Redirect(node) {
        if (node.op !== AppAll) return;
        const [start] = sourceCode.getRange(node);
        const { word } = node;
        const exact = word !== undefined && sourceCode.text.startsWith(OPERATOR, start);
        context.report({
          node,
          messageId: 'appendAll',
          data: { ...gate },
          suggest: exact
            ? [
                {
                  messageId: 'useAppendRedirects',
                  data: { file: sourceCode.getText(word) },
                  fix: (fixer) => [
                    fixer.replaceTextRange([start, start + OPERATOR.length], '>>'),
                    fixer.insertTextAfter(word, ' 2>&1'),
                  ],
                },
              ]
            : [],
        });
      },
    };
  },
});
