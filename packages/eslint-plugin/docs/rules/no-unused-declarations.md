# `sh/no-unused-declarations`

Disallow declaring external commands a script never uses, so that a script's declared
dependencies match what it actually runs.

| Configs | Fixable                       | Languages |
| ------- | ----------------------------- | --------- |
| none    | autofix (via the convention) | `sh/sh`   |

## Rule details

A declaration that outlives the command it names makes a script's stated dependencies lie. An
installer provisions a tool nothing runs, and a reviewer trusts a list that is no longer the
script's real surface. This rule reports each declared command the script never uses. It is the
converse of [`sh/no-undeclared-commands`](./no-undeclared-commands.md).

The rule needs a **declaration convention**, which says how your project declares commands. Bind
one with `settings.sh.declarationConvention`. The plugin ships one, `commentPragma`, which reads
`# uses: jq curl` comments from a script's header. See
[Declaration conventions](../declaration-conventions.md) to write your own. **With no convention
bound, the rule reports nothing**, so turning it on is safe until your project picks a convention.

**Used** means exactly what it means for `sh/no-undeclared-commands`: both rules compute usage
the same way, so a command one rule counts as used, the other never reports as unused. In short:

- A command is used when the script runs it by a name known from the source, anywhere in the
  file: the top level, function bodies, loops, conditionals, pipelines, and command substitutions
  (`$(…)` and backquotes) in any position.
- **Wrappers are followed to the command they run.** `sudo rsync -a . host:` uses both `sudo`
  and `rsync`, and in `bats` files `run curl x` uses `curl`. Your own wrappers count once you list
  them in `transparentWrappers` (below).
- **Builtins and functions defined in the file are never used commands**, so declaring one is
  always reported. `# uses: cd` is stale even in a script that runs `cd`. Which names are builtins
  depends on `languageOptions.dialect`; see
  [`sh/no-undeclared-commands`](./no-undeclared-commands.md#rule-details) for the lists.
- **Dynamic command words use nothing.** `"$tool" .` names no command the rule can know, so it
  does not keep any declaration alive.
- **Commands inside strings are not used.** `bash -c 'jq .'` uses `bash`, not `jq`.

Each declaration of an unused command is reported once (message `unusedDeclaration`), at the
text the convention says declares it. With `commentPragma`, that is the name in the `# uses:`
line. A name declared twice and never used is reported at both declarations.

### Autofix

Only the convention knows its own syntax, so the convention makes the fix. When the bound
convention provides a `removeDeclaration` hook, each report carries the edit that hook returns.
When it has no hook, or the hook returns `null` for a declaration, that report has no fix.

With `commentPragma`, the fix removes the name and the space before or after it, so
`# uses: jq curl` becomes `# uses: jq` when only `jq` is used. When the last name on a line goes,
the whole line goes with its `\n` or `\r\n`. When several names on one line are unused, their
edits touch, so ESLint applies one per pass. `eslint --fix` runs passes until nothing changes, so
a line whose every name is unused is removed entirely.

## Options

- `transparentWrappers` (`string[]`, default `[]`): names of your project's own wrapper
  commands, added to the built-in wrappers. The word after a listed wrapper is the command it
  runs, so with `['with-retry']`, `with-retry curl x` uses `curl` and a declaration of `curl` is
  not stale. A listed wrapper takes no flags: in `with-retry -n 3 curl`, the rule stops at `-n`.
  Give this option the same value as `sh/no-undeclared-commands`' option of the same name, or the
  two rules will disagree about what the script uses.

The convention is not a rule option. Bind it in `settings`, because ESLint copies rule options
with `structuredClone`, which cannot copy a convention's methods.

```js
// eslint.config.js
import sh, { commentPragma } from '@eslint-sh/eslint-plugin';

const wrappers = { transparentWrappers: ['with-retry'] };

export default [
  {
    files: ['**/*.sh'],
    plugins: { sh },
    language: 'sh/sh',
    settings: { sh: { declarationConvention: commentPragma } },
    rules: {
      'sh/no-undeclared-commands': ['error', wrappers],
      'sh/no-unused-declarations': ['error', wrappers],
    },
  },
];
```

## Examples

With `commentPragma` bound and `{ transparentWrappers: ['with-retry'] }`:

### Incorrect

```sh
#!/usr/bin/env bash
# uses: jq curl docker   # docker is never run
# uses: cd               # cd is a builtin, never a declared dependency
# uses: lint             # lint is a function defined below
lint() { shellcheck "$@"; }
curl -s "$URL" | jq .
```

### Correct

```sh
#!/usr/bin/env bash
# uses: jq curl git sudo date with-retry
with-retry curl -s "$URL" | jq .   # curl runs through the configured wrapper
sudo git pull                      # git runs through sudo
echo "built $(date +%s)"           # date is used inside $(…)
```

## When not to use it

Turn the rule off when your project doesn't track script dependencies, or when its declarations
deliberately list more than the script runs, such as tools a sourced library or a child script
needs. The rule only sees the file it lints, so a command used only by a sourced file reads as
unused.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck has no equivalent. It checks how a script uses commands, not which commands the
script says it depends on, and it has no notion of a project's declaration convention to compare
against. Keeping a dependency manifest honest is project policy, which is the kind of rule
shellcheck cannot be configured to express.
