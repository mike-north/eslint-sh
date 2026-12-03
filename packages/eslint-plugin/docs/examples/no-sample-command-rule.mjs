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
          if (index === undefined || (!effective.static && chainIndices.length > 1)) continue;

          const facts = site.argvFacts.at(index);
          if (facts?.resolution !== effective) continue;

          const text = effective.static ? effective.text : undefined;
          const name = facts.basename.known
            ? facts.basename.text
            : text?.slice(text.lastIndexOf('/') + 1);
          const word = site.node.args.at(index);
          if (name === 'sample-tool' && word) {
            context.report({ node: word, messageId: 'match' });
          }
        }
      },
    };
  },
});
