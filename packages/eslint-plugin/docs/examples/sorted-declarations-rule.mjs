/**
 * A rule of your own that reads the bound declaration convention: it reports
 * a declaration that is out of alphabetical order. From
 * `../declaration-conventions.md`, and run in CI.
 */
import { defineShellRule, resolveDeclarationConvention } from '@eslint-sh/eslint-plugin';

const sortedDeclarations = defineShellRule({
  meta: {
    type: 'suggestion',
    schema: [],
    messages: { unsorted: 'Declare `{{name}}` before `{{previous}}`.' },
  },
  create(context) {
    // The bound convention, checked exactly as the built-in rules check it;
    // `null` when none is bound, and then the rule has nothing to check.
    const convention = resolveDeclarationConvention(context);
    if (convention === null) {
      return {};
    }
    return {
      File() {
        const { sourceCode } = context;
        // `context` tells the convention which file it is reading. Only
        // declarations written in the script have a range to report at.
        const declared = convention
          .declaredCommands(sourceCode, context)
          .filter((each) => each.kind === undefined || each.kind === 'script');
        for (let i = 1; i < declared.length; i++) {
          const previous = declared[i - 1].name;
          const { name, range } = declared[i];
          if (name < previous) {
            context.report({
              loc: {
                start: sourceCode.getLocFromIndex(range[0]),
                end: sourceCode.getLocFromIndex(range[1]),
              },
              messageId: 'unsorted',
              data: { name, previous },
            });
          }
        }
      },
    };
  },
});

export default sortedDeclarations;
