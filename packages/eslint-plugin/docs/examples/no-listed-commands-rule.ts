/**
 * The TypeScript custom rule from the custom-rule tutorial
 * (`../custom-rule-tutorial.md`, step 10). This package's test suite
 * asserts the tutorial's code fence matches this file byte-for-byte,
 * type-checks it against the package's published declarations, and runs it
 * through a real `eslint` `Linter`.
 *
 * It reports any command named in its `commands` option, including through a
 * wrapper such as `sudo`. Every type comes from `@eslint-sh/eslint-plugin`:
 * the options and message ids passed to `defineShellRule` flow into
 * `context.options` and `context.report`, and `ShellRuleContext` types the
 * helper that reports outside `create()`.
 *
 * @see ../custom-rule-tutorial.md — the tutorial this rule backs
 */
import { defineShellRule } from '@eslint-sh/eslint-plugin';
import type { ShellCommandSite, ShellRuleContext } from '@eslint-sh/eslint-plugin';

/** The rule's one options object; `commands` defaults to `[]`. */
type Options = [{ commands?: string[] }?];

/** Reports the program named by `site`, after wrappers, including interpreters running strings. */
function reportIfListed(
  context: ShellRuleContext<Options, 'listed'>,
  site: ShellCommandSite,
  listed: ReadonlySet<string>,
): void {
  const { effective } = site.resolveInvokedCommand({ embeddedCommandInterpreters: [] });
  if (effective.static && listed.has(effective.text)) {
    context.report({ node: site.node, messageId: 'listed', data: { name: effective.text } });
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
