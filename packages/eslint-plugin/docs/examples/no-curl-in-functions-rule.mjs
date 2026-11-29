/**
 * The "every command in the file" custom rule from the custom-rule tutorial
 * (`../custom-rule-tutorial.md`, step 5). Plain, directly-runnable
 * JavaScript; this package's test suite imports this exact file and
 * asserts the tutorial's code fence matches it byte-for-byte.
 *
 * It reports `curl` run anywhere inside a shell function, including through a
 * wrapper (`sudo curl …`) or inside a command substitution in that function.
 * Instead of tracking "am I inside a function?" while visiting nodes, it reads
 * every command once from `context.sourceCode.getCommandInventory().commands`, whose
 * `context` frames (outermost first) already say how each command is reached.
 *
 * @see ../custom-rule-tutorial.md — the tutorial this rule backs
 */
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
          const { effective } = site.resolveInvokedCommand();
          if (!effective.static || effective.text !== 'curl') {
            continue;
          }

          // Frames run outermost first, so the last `function` frame is the
          // function that directly contains this command.
          const fn = site.context.findLast((frame) => frame.kind === 'function');
          if (fn) {
            const [name] = fn.names;
            if (typeof name === 'string') {
              context.report({ node: site.node, messageId: 'curlInFunction', data: { name } });
            } else {
              context.report({ node: site.node, messageId: 'curlInUnnamedFunction' });
            }
          }
        }
      },
    };
  },
});

export default noCurlInFunctions;
