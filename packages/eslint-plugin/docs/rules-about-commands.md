# Rules about commands

Start with `context.sourceCode.getCommandInventory()` when a rule depends on which command
a script invokes. This example reports invocations of the placeholder `sample-tool`, including
`"sample-tool"`, `\sample-tool`, `/usr/bin/sample-tool`, `env sample-tool`, `sudo sample-tool`,
`command sample-tool`, and `timeout 5 sample-tool`.

Save [`no-sample-command-rule.mjs`](./examples/no-sample-command-rule.mjs) next to your
[`eslint.config.js`](./custom-rule-tutorial.md#1-run-one-local-rule):

```mjs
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
```

The `File` listener reads the inventory once for the whole file. Each command site can
`resolveInvokedCommand()` through the analyzer's transparent wrappers. When `effective.static`
is true, the final `chainIndices` entry is the effective command's position in the original
arguments. Use that index in two places:

- `site.argvFacts[index].basename` is the basename fact. Compare its `text` when `known` is true.
  For `/usr/bin/sample-tool`, `effective.text` is the full path and the basename is `sample-tool`.
- `site.node.args[index]` is the original command word. Reporting on it highlights
  `"/usr/bin/sample-tool"` in `env "/usr/bin/sample-tool"`, including its quotes.

The inventory's `uncertainties` describe opaque executable constructs. In Zsh,
`echo "${items[(r)$(sample-tool)]}"` has an `echo` site and an `opaque-zsh-subscript`
uncertainty for the reverse-subscript pattern. Treat such entries as a sign that the
inventory may be incomplete.

Also check each site's `effective` result. For `bash -c "sample-tool arg"`, the inventory
has a `bash` site and an empty `uncertainties` list. Resolving that site gives
`{ static: false, reason: 'embedded-command' }`, because the analyzer leaves the command
string opaque. A dynamic command word like `"$tool" arg` also gives a non-static result.
The example reports known matches. A rule that needs wider coverage must account for both
inventory uncertainties and non-static site resolutions.

Use a [selector](./selectors.md) for syntax-only rules. For example,
`:expansion:not(DblQuoted :expansion)` selects unquoted expansions outside double quotes.
