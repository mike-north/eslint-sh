# `sh/no-undeclared-commands`

Require every external command a script uses to be declared, so that a script's dependencies
are stated up front instead of discovered when a command is missing.

| Configs | Fixable     | Languages |
| ------- | ----------- | --------- |
| `agent-authored` (inert until a declaration convention is bound) | not fixable | `sh/sh` |

## Rule details

A script depends on every external command it runs, and any of them can be missing on the
machine it lands on. When your project states each script's dependencies, this rule keeps that
statement complete: it reports each command the script uses but does not declare.

The rule needs a **declaration convention**, which says how your project declares commands. Bind
one with `settings: { sh: { declarationConvention: commentPragma } }`. The plugin ships one, `commentPragma`, which reads
`# uses: jq curl` comments from a script's header. See
[Declaration conventions](../declaration-conventions.md) to write your own. **With no convention
bound, the rule reports nothing**, so turning it on is safe until your project picks a convention.

A command is **used** when the script runs it by a name known from the source. The rule looks
at every simple command in the file, wherever it is: the top level, function bodies, loops,
conditionals, pipelines, and command substitutions (`$(…)` and backquotes) in any position,
including arguments, assignment values, redirect targets, `for` lists, and `case` subjects.

- **Wrappers are followed to the command they run.** `sudo`, `env`, `nohup`, `nice`, `timeout`,
  `time`, `command`, and `exec` run the command named after them, so that command is used. A
  wrapper is also used itself when it is an external command: `sudo rsync -a . host:` uses both
  `sudo` and `rsync`. `command` and `exec` are builtins, so `exec rsync …` uses only `rsync`.
  `time` is a keyword in bash, so `time rsync …` uses only `rsync` there; in a `posix` file it
  is the `time` utility and is used too. `command -v jq` only looks `jq` up, so it does not use
  `jq`. In `bats` files, bats' `run` is a wrapper too, with its options (`-N`,
  `!`, `--keep-empty-lines`, `--separate-stderr`, `--`), so `run ! curl x` uses `curl`.
- **Builtins don't count.** The builtin list depends on `languageOptions.dialect`. `bash` and
  `bats` files use the bash builtins (`cd`, `echo`, `local`, `mapfile`, `source`, …). `bats`
  files also leave out the helpers bats-core defines for every test file: `run`, `load`, `skip`,
  `bats_pipe`, `bats_load_safe`, `bats_load_library`, `bats_require_minimum_version`, and
  `bats_test_function`. Helpers from separate libraries, such as bats-assert's
  `assert_success`, are not bats-core's and are still reported. `posix`
  files use the POSIX special and regular built-ins plus `echo`, `printf`, `test` and `[`. So
  `mapfile` is a command in a `posix` file. `mksh` and `zsh` files use the POSIX list for now,
  so their own builtins (`print`, `whence`, `setopt`, …) are reported until they get lists of
  their own.
- **Functions defined in the file don't count**, wherever they are defined, including after the
  call or inside another function. A function named like a command (`curl() { … }`) shadows it.
- **Dynamic command words don't count.** `"$cmd" args`, `${tool} x`, and `$(pick) x` name no
  command the rule can know. `sh/no-dynamic-invocation` reports them. A static wrapper in front
  of one is still used: `sudo "$prog"` uses `sudo`.
- **Commands inside strings don't count.** `bash -c 'jq .'` uses `bash`, not `jq`.

Each undeclared command is reported once (message `undeclaredCommand`), at the word that names
it in its first use. The message says how to declare it, in the convention's own syntax when
the convention has a `declarationHint`. With `commentPragma`:

```text
'curl' is used but not declared. Add `# uses: curl` on a line below the shebang.
```

In a file without a shebang, the message says to add the line as the first line of the file
instead. A convention without a hint ends the message with the generic sentence
"Declare it with the project's declaration convention." A command run by a static path (`./build.sh`) is reported by that path. When only the basename is known, as in `"$dir"/build.sh`, the rule reports the basename.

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
    },
  },
];
```

## Examples

With `commentPragma` bound and `settings: { sh: { transparentWrappers: ['with-retry'] } }`:

### Incorrect

<!-- example: {"convention": "commentPragma", "settings": {"sh": {"transparentWrappers": ["with-retry"]}}, "findings": 6} -->
```sh
#!/usr/bin/env bash
# uses: jq
curl -s "$URL" | jq .        # curl is not declared
echo "built $(date +%s)"     # date, inside $(…), is not declared
sudo systemctl restart app   # neither sudo nor systemctl is declared
with-retry git pull          # git, run by the wrapper, is not declared (nor is with-retry)
```

### Correct

<!-- example: {"convention": "commentPragma", "settings": {"sh": {"transparentWrappers": ["with-retry"]}}} -->
```sh
#!/usr/bin/env bash
# uses: curl jq date
log() { printf '%s\n' "$*"; }   # a function defined here, using only builtins
log "fetching"
curl -s "$URL" | jq .
echo "built $(date +%s)"
cd /tmp && read -r answer       # builtins need no declaration
"$cmd" --version                # a dynamic command word: see sh/no-dynamic-invocation
command -v docker               # looks docker up without running it
```

## When not to use it

Turn the rule off when your project doesn't track script dependencies, or tracks them somewhere
this rule can't read, such as a container image or a system package list. It is also noisy for
scripts that run many repository-local programs by path, since each path is reported until it is
declared.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck has no equivalent. It checks how a script uses commands, not which commands the
script may depend on, and it has no notion of a project's declaration convention to compare
against. A dependency manifest is project policy, which is the kind of rule shellcheck cannot be
configured to express.

Opaque executable syntax is exposed separately in the source command inventory.
This rule reports known undeclared dependencies even when opaque syntax prevents
an exhaustive inventory; absence of reports does not prove dependency completeness.
