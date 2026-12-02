import { defineShellRule } from '@eslint-sh/eslint-plugin';
import type { ShellCommandSite, ShellRuleContext } from '@eslint-sh/eslint-plugin';

/** The rule's one options object; `commands` defaults to `[]`. */
type Options = [{ commands?: string[] }?];

/** Reports the effective command when its basename is listed. */
function reportIfListed(
  context: ShellRuleContext<Options, 'listed'>,
  site: ShellCommandSite,
  listed: ReadonlySet<string>,
): void {
  // The policy also matches the interpreter itself when it runs a command string.
  const { effective, chainIndices } = site.resolveInvokedCommand({ embeddedCommandInterpreters: [] });
  const index = chainIndices.at(-1);
  if (!effective.static || index === undefined) return;

  const basename = site.argvFacts.at(index)?.basename;
  const command = site.node.args.at(index);
  if (basename?.known && listed.has(basename.text) && command) {
    context.report({ node: command, messageId: 'listed', data: { name: basename.text } });
  }
}

const noListedCommands = defineShellRule<Options, 'listed'>({
  meta: {
    type: 'problem',
    docs: {
      description: 'disallow the commands named in the `commands` option',
    },
    schema: [
      {
        type: 'object',
        properties: { commands: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    messages: {
      listed: '`{{name}}` is not allowed in this project.',
    },
  },
  create(context) {
    const listed = new Set(context.options[0]?.commands ?? []);
    return {
      File() {
        for (const site of context.sourceCode.getCommandInventory().commands) {
          reportIfListed(context, site, listed);
        }
      },
    };
  },
});

export default noListedCommands;
