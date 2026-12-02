import { defineShellRule } from '@eslint-sh/eslint-plugin';

const noCurlInFunctions = defineShellRule({
  meta: {
    type: 'suggestion',
    docs: {
      description: 'disallow `curl` inside shell functions',
    },
    schema: [],
    messages: {
      curlInFunction: 'Function `{{name}}` runs `curl`; fetch data before calling it.',
      curlInUnnamedFunction: 'This function runs `curl`; fetch data before calling it.',
    },
  },
  create(context) {
    return {
      File() {
        for (const site of context.sourceCode.getCommandInventory().commands) {
          const { effective, chainIndices } = site.resolveInvokedCommand();
          const index = chainIndices.at(-1);
          if (!effective.static || index === undefined) continue;

          const basename = site.argvFacts[index]?.basename;
          const command = site.node.args[index];
          if (!basename?.known || basename.text !== 'curl' || !command) continue;

          // Frames run outermost first, so the last `function` frame is the
          // function that directly contains this command.
          const fn = site.context.findLast((frame) => frame.kind === 'function');
          if (fn) {
            const [name] = fn.names;
            if (typeof name === 'string') {
              context.report({ node: command, messageId: 'curlInFunction', data: { name } });
            } else {
              context.report({ node: command, messageId: 'curlInUnnamedFunction' });
            }
          }
        }
      },
    };
  },
});

export default noCurlInFunctions;
