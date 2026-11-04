/**
 * The "position-based text edit" custom rule from the custom-rule tutorial
 * (`../custom-rule-tutorial.md`, step 9). Plain, directly-runnable
 * JavaScript; `test/custom-rule-tutorial.test.ts` imports this exact file and
 * asserts the tutorial's code fence matches it byte-for-byte.
 *
 * It reports the bash-only `function name {` form and fixes it to the
 * portable `name() {`. The fix replaces only the text from the `function`
 * keyword through the name, so the body keeps its exact layout, comments and
 * all; printing the whole edited function would re-indent the body instead.
 * The two ends of that text come from the sh-ast record's own positions,
 * converted to string offsets with `getIndexFromSyntaxPos` (sh-ast positions
 * count UTF-8 bytes).
 *
 * @see ../custom-rule-tutorial.md — the tutorial this rule backs
 */
import { defineShellRule } from '@eslint-sh/eslint-plugin';

const noFunctionKeyword = defineShellRule({
  meta: {
    type: 'suggestion',
    fixable: 'code',
    docs: {
      description: 'prefer `name() { … }` over the `function` keyword',
    },
    schema: [],
    messages: {
      useParens: 'Declare `{{name}}` as `{{name}}() { … }`, without the `function` keyword.',
    },
  },
  create(context) {
    const { sourceCode } = context;
    return {
      FuncDecl(node) {
        const decl = sourceCode.getSyntax(node);
        // Only `function name {`: not `function name() {`, `name() {`, or
        // zsh's several-name form.
        if (!decl.RsrvWord || decl.Parens || decl.Name === null || decl.Names !== null) {
          return;
        }
        // A name that is not valid UTF-8 arrives as bytes, not a string.
        const name = decl.Name.Value;
        if (typeof name !== 'string') {
          return;
        }
        const start = sourceCode.getIndexFromSyntaxPos(decl.Position);
        const end = sourceCode.getIndexFromSyntaxPos(decl.Name.ValueEnd);
        context.report({
          node,
          messageId: 'useParens',
          data: { name },
          fix: (fixer) => fixer.replaceTextRange([start, end], `${name}()`),
        });
      },
    };
  },
});

export default noFunctionKeyword;
