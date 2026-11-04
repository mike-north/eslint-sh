/**
 * The "printed fix" custom rule from the custom-rule tutorial
 * (`../custom-rule-tutorial.md`, step 8). Plain, directly-runnable
 * JavaScript; `test/custom-rule-tutorial.test.ts` imports this exact file and
 * asserts the tutorial's code fence matches it byte-for-byte.
 *
 * It reports backtick command substitution (`` `date` ``) and fixes it to
 * `$(date)`. Instead of rewriting text by hand, which would have to re-escape
 * nested backticks and backslashes, the fix edits a copy of the substitution's
 * sh-ast record from `getEditableSyntax` and lets sh-ast's printer write the
 * new text with `getPrintedReplacement`. The original syntax every other rule
 * reads stays unchanged.
 *
 * @import { PrintOptions } from '@eslint-sh/eslint-plugin/syntax'
 * @see ../custom-rule-tutorial.md — the tutorial this rule backs
 */
import { defineShellRule } from '@eslint-sh/eslint-plugin';

/**
 * Prints nested lines with two spaces per level instead of the printer's
 * default tabs.
 * @type {PrintOptions}
 */
const printOptions = { Indent: 2 };

const noBackticks = defineShellRule({
  meta: {
    type: 'suggestion',
    fixable: 'code',
    docs: {
      description: 'prefer `$(…)` over backtick command substitution',
    },
    schema: [],
    messages: {
      backticks: 'Use `$(…)` instead of backticks for command substitution.',
    },
  },
  create(context) {
    const { sourceCode } = context;
    return {
      CmdSubst(node) {
        if (!node.backquotes) {
          return;
        }
        // An independent copy: editing it changes neither the lint view nor
        // the syntax other rules read.
        const copy = sourceCode.getEditableSyntax(node);
        copy.Backquotes = false;
        const { range, text } = sourceCode.getPrintedReplacement(node, copy, printOptions);
        context.report({
          node,
          messageId: 'backticks',
          fix: (fixer) => fixer.replaceTextRange(range, text),
        });
      },
    };
  },
});

export default noBackticks;
