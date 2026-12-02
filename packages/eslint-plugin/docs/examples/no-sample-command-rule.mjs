import { defineShellRule } from '@eslint-sh/eslint-plugin';

export default defineShellRule({
  meta: {
    type: 'suggestion',
    schema: [],
    messages: { match: 'This script invokes sample-tool.' },
  },
  create(context) {
    return {
      File() {
        const { commands } = context.sourceCode.getCommandInventory();
        for (const site of commands) {
          const { effective, chainIndices } = site.resolveInvokedCommand();
          const index = chainIndices.at(-1);
          if (!effective.static || index === undefined) continue;

          const basename = site.argvFacts[index]?.basename;
          const word = site.node.args[index];
          if (basename?.known && basename.text === 'sample-tool' && word) {
            context.report({ node: word, messageId: 'match' });
          }
        }
      },
    };
  },
});
