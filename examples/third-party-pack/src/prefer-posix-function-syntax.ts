/**
 * An autofix rule: `function name { … }` (a bash-ism) becomes the portable `name() { … }`.
 *
 * The fix replaces only the span from the `function` keyword through the name, so the body keeps
 * its exact layout (a printer round trip would reflow it). Both ends come from the lint-view
 * nodes' `range`, which already counts UTF-16 units like the string the fix edits, so non-ASCII
 * text before the declaration needs no conversion; and the node's fields are typed, so reading
 * them needs no guard.
 *
 * Only a `function name` declaration with one name and no parentheses is rewritten.
 */
import { defineShellRule } from '@eslint-sh/eslint-plugin';

/** Offers the POSIX spelling for function declarations. @public */
export const preferPosixFunctionSyntax = defineShellRule({
  meta: {
    type: 'suggestion',
    fixable: 'code',
    docs: {
      description: 'prefer `name() { … }` over the `function` keyword',
      url: 'https://example.invalid/shell-rule-pack/prefer-posix-function-syntax',
    },
    schema: [],
    messages: {
      useParens: 'Declare `{{name}}` as `{{name}}() { … }` instead of with the `function` keyword.',
    },
  },
  create(context) {
    return {
      FuncDecl(node) {
        const { name } = node;
        if (!node.rsrvword || node.parens || name === undefined || node.names.length > 0) return;

        context.report({
          node,
          messageId: 'useParens',
          data: { name: name.value },
          fix: (fixer) => fixer.replaceTextRange([node.range[0], name.range[1]], `${name.value}()`),
        });
      },
    };
  },
});
