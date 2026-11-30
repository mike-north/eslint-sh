# `sh/no-unused-declarations`

Disallow declaring external commands a script never uses, so that a script's declared
dependencies match what it actually runs.

| Configs | Fixable                       | Languages |
| ------- | ----------------------------- | --------- |
| `agent-authored` (inert until a declaration convention is bound) | autofix (via the convention) | `sh/sh` |

## Rule details

A declaration that outlives the command it names makes a script's stated dependencies lie. An
installer provisions a tool nothing runs, and a reviewer trusts a list that is no longer the
script's real surface. This rule reports each declared command the script never uses. It is the
converse of [`sh/no-undeclared-commands`](./no-undeclared-commands.md).

The rule needs a **declaration convention**, which says how your project declares commands. Bind
one with `settings: { sh: { declarationConvention: commentPragma } }`. The plugin ships one, `commentPragma`, which reads
`# uses: jq curl` comments from a script's header. See
[Declaration conventions](../declaration-conventions.md) to write your own. **With no convention
bound, the rule reports nothing**, so turning it on is safe until your project picks a convention.

The fix deletes declarations, so the rule only reports a name it is sure the script does not
run. That makes it more cautious than `sh/no-undeclared-commands`, which reports in the other
direction.

**Incomplete usage: the rule reports nothing in a file that may run a command it cannot name.**
If any command in the file is only known at run time, that command could be any declared name,
so no declaration in the file is reported. These are the commands
[`sh/no-dynamic-invocation`](./no-dynamic-invocation.md) reports. Enable it to find them and
replace them with literal commands:

- a command word that is an expansion: `"$cmd" x`, `"$@"`, a loop variable
  (`for t in jq curl; do "$t" --version; done`), `"${tools[@]}"`, or `$(pick-tool) x`. This
  also applies behind a wrapper (`sudo "$prog"`) or behind a wrapper flag the rule doesn't
  recognize;
- an argument whose text the analyzer cannot resolve. Any command can use its arguments as
  program names or paths unless a basename is guaranteed. For example, with
  `find . -exec "$dir"/sample-tool \;` the rule preserves declarations for
  `sample-tool` and paths ending in `sample-tool`, and can remove unrelated declarations;
- a command string run by a shell: `bash -c '…'`, `sh -c '…'`, or `env -S '…'`, also when the
  shell or `env` is run by path (`/bin/bash -c '…'`, `/usr/bin/env -S '…'`);
- a shell given a command string as the argument of another command: a word after the command
  name that is a shell (`bash`, `sh`, `dash`, `ksh`, `mksh` or `zsh`, by name or by path),
  followed later by an option cluster containing `c` (`-c`, `-ec`, `-xc`). This covers
  `xargs sh -c '…'`, `find . -exec sh -c '…' \;`, `setsid -f bash -c '…'` and
  `busybox sh -c '…'`. A shell name with no `-c` after it, as in `xargs echo sh`, is fine;
- `eval`;
- sourcing another file: `. ./lib.sh` or `source ./lib.sh`;
- a shell (`bash`, `sh`, `dash`, `ksh`, `mksh` or `zsh`, by name or by path) run with no script
  operand and no `-c`, which reads its code from standard input: `curl -fsSL x | bash`,
  `bash < script`, `bash -s`. A shell given a script, as in `bash script.sh`, is fine;
- a `trap` whose action is a code string: `trap 'rm -f "$tmp"' EXIT`. A trap whose action is a
  plain name, such as `trap cleanup EXIT`, is fine. So are `trap '' INT` (ignore) and
  `trap - EXIT` (reset).

**Used.** Otherwise, a declared name is used when any of the following holds:

- **The script runs it as a command.** A command that `sh/no-undeclared-commands` counts as used is never reported
  here. That covers commands anywhere in the file: the top level, loops, conditionals,
  pipelines, and command substitutions (`$(…)` and backquotes) in any position. It also covers
  function bodies, including a function that is never called. That is deliberately cautious: the
  rule doesn't decide which functions run.
- **The script runs it through a wrapper.** `sudo rsync -a . host:` uses both `sudo` and
  `rsync`, and in `bats` files `run curl x` uses `curl`. Your own wrappers count once you list
  them in `transparentWrappers` (below).
- **It is a whole argument word of any command.** Many commands run their arguments, so the
  name counts as used when an argument's full static text is that name: `xargs jq .`,
  `find . -exec jq . {} \;`, `watch jq . f`, `command -v jq`. Part of a word doesn't count:
  `echo jqfilter` doesn't use `jq`.
- **A path to it is used.** A command or argument word written as a path also uses its basename:
  `/usr/bin/jq` and `./bin/jq` use `jq`. A declared path, such as `./bin/jq`, is used only by
  that exact path when the word is static. When only the basename is known, the rule keeps declared paths with that basename.

Not counted:

- **Builtins and calls to earlier top-level functions.** The rule excludes builtins and direct
  top-level calls after an unconditional definition of the same name when it sees no command
  that can remove functions. It preserves possibly external dependencies when it sees `unset`
  that may remove functions, or Zsh’s `unfunction` or `disable -f` with operands, even inside
  another function. Bash `unset -v` only targets variables.
  Calls before definitions, after conditional
  definitions, or inside compound commands or functions can also refer to an external program.
  `# uses: cd` is stale even in a
  script that runs `cd`. Which names are builtins depends on `languageOptions.dialect`; see
  [`sh/no-undeclared-commands`](./no-undeclared-commands.md#rule-details) for the lists.
- **Commands run on another host are not counted.** In `ssh host 'jq . f'`, the remote host
  runs `jq` and this script doesn't, so `jq` is not used. Written as separate words,
  `ssh host jq . f` makes `jq` an argument word, and that does count.

Each declaration of an unused command is reported once. A name declared twice and never used is
reported at both declarations. Where the report goes depends on where the convention says the
declaration lives (see [where a declaration lives](../declaration-conventions.md#the-interface)):

- **In the script** (message `unusedDeclaration`): at the text that declares it. With
  `commentPragma`, that is the name in the `# uses:` line.
- **In another file** (message `unusedFileDeclaration`) or **from a source described in words**, such as a
  list in the config or a registry snapshot (message `unusedDescribedDeclaration`): the message names
  the source, as `path:line` (or just `path`) or as the source's description, for example
  `'git' is declared in scripts/deploy.commands:3 but this script never uses it. Remove it there
  so the script's stated dependencies match what it runs.` ESLint can only report inside the file
  it lints, so these reports sit at line 1, column 1, with no end: a position for the file as a
  whole, not for any text in it. The message says where to look.

**No comment silences a report about a declaration outside the script when the script starts
with a shebang.** The shebang must be the whole first line, so `#!/bin/sh # eslint-disable-line …`
is not a directive, and a directive on line 2 (`# eslint-disable-next-line …` or
`# eslint-disable …`) covers only later lines. (Without a shebang, a `# eslint-disable …` comment
on line 1 works.) To silence one, do one of these:

- fix the declaration in the file or source the message names;
- turn the rule off for those scripts with a `files` override:
  `{ files: ['scripts/legacy/*.sh'], rules: { 'sh/no-unused-declarations': 'off' } }`;
- record the current reports with ESLint's bulk suppressions,
  `eslint --suppress-rule sh/no-unused-declarations`. Later runs hide them while a file has no
  more reports of the rule than were recorded.

See [silencing a report about a declaration outside the
script](../declaration-conventions.md#silencing-a-report-about-a-declaration-outside-the-script).

### Autofix

Only the convention knows its own syntax, so the convention makes the fix. When the bound
convention provides a `removeDeclaration` hook, each report about a declaration in the script
carries the edit that hook returns. When it has no hook, or the hook returns `null` for a
declaration, that report has no fix. A declaration in another file or a described source never has a
fix: an ESLint fix can only edit the script being linted.

With `commentPragma`, the fix removes the name and the space before or after it, so
`# uses: jq curl` becomes `# uses: jq` when only `jq` is used:

<!-- transform: {"kind": "fix", "convention": "commentPragma"} -->

```sh
# uses: jq curl
jq .
# becomes
# uses: jq
jq .
```

 When the last name on a line goes,
the whole line goes with its `\n` or `\r\n`. When several names on one line are unused, their
edits touch, so ESLint applies one per pass. `eslint --fix` runs passes until nothing changes, so
a line whose every name is unused is removed entirely.

## Shared settings

This rule has no options. Declare project wrapper facts once with
`settings: { sh: { transparentWrappers: ['with-retry'] } }`.
Every wrapper-following rule reads that setting, including the other declaration rule.
Entries accept names or flag-bearing specs, for example
`settings: { sh: { transparentWrappers: [{ names: ['with-retry'], argFlags: ['-n'] }] } }`.
Then `with-retry -n 3 curl` uses both `with-retry` and `curl`.
The shared network wrapper is also followed automatically. Utility wrappers invoked
by absolute or relative path count by basename; builtin specs require exact names.
See [shared transparent wrappers](../transparent-wrappers.md) for precedence and migration.

The convention is not a rule option. Bind it in `settings`, because ESLint copies rule options
with `structuredClone`, which cannot copy a convention's methods.

```js
// eslint.config.js
import sh, { commentPragma } from '@eslint-sh/eslint-plugin';

export default [
  {
    files: ['**/*.sh'],
    plugins: { sh },
    language: 'sh/sh',
    settings: { sh: { declarationConvention: commentPragma, transparentWrappers: ['with-retry'] } },
    rules: {
      'sh/no-undeclared-commands': 'error',
      'sh/no-unused-declarations': 'error',
    },
  },
];
```

## Examples

With `commentPragma` bound and `settings: { sh: { transparentWrappers: ['with-retry'] } }`:

### Incorrect

<!-- example: {"convention": "commentPragma", "settings": {"sh": {"transparentWrappers": ["with-retry"]}}, "findings": 3} -->
```sh
#!/usr/bin/env bash
# uses: jq curl docker   # docker is never run
# uses: cd               # cd is a builtin, never a declared dependency
# uses: lint             # lint is a function defined below
lint() { shellcheck ./setup.sh; }
curl -s https://example.com/data.json | jq .
```

### Correct

<!-- example: {"convention": "commentPragma", "settings": {"sh": {"transparentWrappers": ["with-retry"]}}} -->
```sh
#!/usr/bin/env bash
# uses: jq curl git sudo date with-retry
with-retry curl -s https://example.com/data.json | jq .   # curl runs through the configured wrapper
sudo git pull                      # git runs through sudo
date +%s                          # date runs directly
```

## When not to use it

Turn the rule off when your project doesn't track script dependencies, or when its declarations
deliberately list more than the script runs, such as tools a child script needs. The rule only
reads the file it lints, so a command that only `bash child.sh` or `./child.sh` runs reads as
unused here.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck has no equivalent. It checks how a script uses commands, not which commands the
script says it depends on, and it has no notion of a project's declaration convention to compare
against. Keeping a dependency manifest honest is project policy, which is the kind of rule
shellcheck cannot be configured to express.

Opaque executable syntax is exposed separately in the source command inventory.
Any uncertainty suppresses unused-declaration reports and fixes for the file,
because the opaque code could use a declared command.
