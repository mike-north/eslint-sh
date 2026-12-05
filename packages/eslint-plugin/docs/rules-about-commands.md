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
```

The `File` listener reads the inventory once for the whole file. Each command site can
`resolveInvokedCommand()` through the analyzer's transparent wrappers. The final `chainIndices`
entry points to the original word associated with `effective`. Check that `effective` is the
same object as that word's `argvFacts[index].resolution` before using its basename. A synthetic
result, such as one for an interpreter's `-c` flag, has a different object.

The example also skips a non-static word reached through a wrapper. Its role may still be
unresolved even when the word has a known basename. In `env "A=$v"/sample-tool printf OK`,
the word with basename `sample-tool` is an environment assignment, and `printf` is the command.

- Use the basename fact's `text` when `known` is true. In a direct `"$dir"/sample-tool` call,
  the directory varies and the basename is still `sample-tool`.
- When the basename fact is unknown and `effective.static` is true, take the last path component
  of `effective.text`. This also covers Zsh `command sample-tool`.
- Report on `site.node.args[index]` to highlight the original spelling, including quotes and any
  directory prefix.

The inventory's `uncertainties` describe opaque executable constructs. In Zsh,
`echo "${items[(r)$(sample-tool)]}"` has an `echo` site and an `opaque-zsh-subscript`
uncertainty for the reverse-subscript pattern. Treat such entries as a sign that the
inventory may be incomplete.

For `bash -c "sample-tool arg"`, the inventory
has a `bash` site and an empty `uncertainties` list. Resolving that site gives
`{ static: false, reason: 'embedded-command' }`, because the analyzer leaves the command
string opaque. When neither the basename nor the text is known, as in `"$tool" arg`, this
example skips the site. A rule that requires every invocation to be reviewable should report
unresolved sites as well as opaque constructs from `uncertainties`. The inventory can have an
empty `uncertainties` list even when a site is unresolved.

Use a [selector](./selectors.md) for syntax-only rules. For example,
`:expansion:not(DblQuoted :expansion)` selects unquoted expansions outside double quotes.
