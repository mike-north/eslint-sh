import { defineShellRule } from '@eslint-sh/eslint-plugin';
import type { ShellCommandSite, ShellRuleContext } from '@eslint-sh/eslint-plugin';

/** The rule's one options object; `commands` defaults to `[]`. */
type Options = [{ commands?: string[] }?];

/** Reports the effective command when its basename or full static path is listed. */
function reportIfListed(
  context: ShellRuleContext<Options, 'listed'>,
  site: ShellCommandSite,
  listed: ReadonlySet<string>,
): void {
  // The policy also matches the interpreter itself when it runs a command string.
  const { effective, chainIndices } = site.resolveInvokedCommand({
    embeddedCommandInterpreters: [],
  });
  const index = chainIndices.at(-1);
  if (index === undefined || (!effective.static && chainIndices.length > 1)) return;

  const facts = site.argvFacts.at(index);
  if (facts?.resolution !== effective) return;

  const text = effective.static ? effective.text : undefined;
  const basename = facts.basename.known
    ? facts.basename.text
    : text?.slice(text.lastIndexOf('/') + 1);
  const name = [text, basename].find((entry) => entry !== undefined && listed.has(entry));
  const command = site.node.args.at(index);
  if (name !== undefined && command) {
    context.report({ node: command, messageId: 'listed', data: { name } });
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
