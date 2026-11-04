/**
 * An autofix rule: `function name { … }` (a bash-ism) becomes the portable `name() { … }`.
 *
 * The fix replaces only the span from the `function` keyword through the name, so the body keeps
 * its exact layout (a printer round trip would reflow it). The span's ends come from the sh-ast
 * record's positions, converted with the plugin's `getIndexFromSyntaxPos`: sh-ast positions count
 * UTF-8 bytes, so using them as string offsets would corrupt the fix whenever non-ASCII text
 * precedes the declaration.
 *
 * Only a `function name` declaration with one name and no parentheses is rewritten.
 */
import type { FuncDecl } from '@eslint-sh/eslint-plugin/syntax';
import { SHELL_LANGUAGE_ID } from './rule-types.js';
import type { PackRule } from './rule-types.js';

export const preferPosixFunctionSyntax: PackRule<'useParens'> = {
  meta: {
    type: 'suggestion',
    fixable: 'code',
    docs: {
      description: 'prefer `name() { … }` over the `function` keyword',
      url: 'https://example.invalid/shell-rule-pack/prefer-posix-function-syntax',
    },
    languages: [SHELL_LANGUAGE_ID],
    schema: [],
    messages: {
      useParens: 'Declare `{{name}}` as `{{name}}() { … }` instead of with the `function` keyword.',
    },
  },
  create(context) {
    const { sourceCode } = context;
    return {
      FuncDecl(node) {
        const record = sourceCode.getSyntax(node);
        if (record?.Type !== 'FuncDecl') return;
        const decl: FuncDecl = record;
        if (!decl.RsrvWord || decl.Parens || decl.Name === null || decl.Names !== null) return;
        // A name that is not valid UTF-8 arrives as bytes; there is nothing readable to report.
        const name = decl.Name.Value;
        if (typeof name !== 'string') return;

        const keywordStart = sourceCode.getIndexFromSyntaxPos(decl.Position);
        const nameEnd = sourceCode.getIndexFromSyntaxPos(decl.Name.ValueEnd);
        context.report({
          node,
          messageId: 'useParens',
          data: { name },
          fix: (fixer) => fixer.replaceTextRange([keywordStart, nameEnd], `${name}()`),
        });
      },
    };
  },
};
