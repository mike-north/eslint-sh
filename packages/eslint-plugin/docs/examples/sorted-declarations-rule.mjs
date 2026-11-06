/**
 * A rule of your own that reads the bound declaration convention: it reports
 * a declaration that is out of alphabetical order. From
 * `../declaration-conventions.md`, and run in CI.
 */
import {
  defineShellRule,
  getDeclaredCommands,
} from '@eslint-sh/eslint-plugin';

const sortedDeclarations = defineShellRule({
  meta: {
    type: 'suggestion',
    schema: [],
    messages: { unsorted: 'Declare `{{name}}` before `{{previous}}`.' },
  },
  create(context) {
    return {
      File() {
        const { sourceCode } = context;
        // The file's declarations, checked as the built-in rules check them.
        // Only those written in the script have a range to report at.
        const declarations = getDeclaredCommands(context);
        if (declarations === null) {
          return;
        }
        const declared = declarations.filter(
          (each) => each.kind === 'script',
        );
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
