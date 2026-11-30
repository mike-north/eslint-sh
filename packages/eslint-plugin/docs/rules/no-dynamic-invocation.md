# `sh/no-dynamic-invocation`

Disallow commands whose executed command cannot be statically determined, so that every command
a script can run is readable from its source.

| Configs | Fixable      | Languages |
| ------- | ------------ | --------- |
| `agent-authored` | not fixable | `sh/sh` |

## Rule details

To vouch for a script, a reviewer has to know every command it can run. A command word whose
value is only known at run time defeats that: `"$cmd" args`, `${tool} x`, `$(pick-tool) x`, and
`"${cmd[@]}"` can each run anything. So can a string of shell code handed to another shell:
`bash -c "$x"` and `sh -c '…'` run code that is a string to the reader, not commands.

The rule checks every simple command in the file, wherever it appears: top level, functions,
loops, conditionals, pipelines, and command and process substitutions. So in
`echo "$("$cmd")"`, the inner `"$cmd"` reports.

For each command, the rule finds the command that actually runs by following _transparent
wrappers_: commands that run the word after them. `time ls` runs `ls`, and
`sudo -u deploy "$prog"` runs `"$prog"`. The wrappers followed are:

- `command`, `exec`, `env`, `nohup`, `nice`, `time`, `timeout`, and `sudo`, with their own
  options skipped (`timeout 10 ls`, `env FOO=1 ls`). `command -v name` only looks `name` up, so
  it runs nothing else.
- Bash's `builtin`.
- Shells invoked as commands: `bash`, `sh`, `dash`, `ksh`, `mksh`, and `zsh`.
  `bash ./build.sh` runs `./build.sh`. `bash -c STRING`, including a one-letter cluster such as
  `bash -lc STRING`, runs an embedded string. `bash -s` and a bare `bash` read commands from
  standard input, so the shell itself is the command.
- Project wrappers declared in `settings: { sh: { transparentWrappers: ['with-retry'] } }`,
  and the shared network wrapper. See [shared transparent wrappers](../transparent-wrappers.md).

A command then reports in one of two ways:

- **`dynamicInvocation`**: the command that runs is not a static word. A word is static only when
  its text is fully known from the source, with no parameter expansion, command substitution,
  tilde, glob, or brace expansion. So `~/bin/tool` reports, because `~` depends on `$HOME`. An
  option a wrapper doesn't recognize, such as `sudo -D /tmp rm x`, also reports: the rule never
  guesses which word is the command.
- **`embeddedCommand`**: the command runs code embedded in a string, as with `bash -c …`,
  `sh -c …`, or `env -S '…'`. It reports even when the string is a literal, because the string is
  never checked as commands. Analyzing the string's contents is out of scope.

The rule is syntactic by design. It doesn't track values, so `cmd=ls; "$cmd"` reports. Aliases
need no handling: non-interactive shells don't expand them, so an alias name is an ordinary
static command word. Utility wrappers match absolute paths by basename, so `/bin/bash -c …` runs an
embedded command. Configured utility wrappers also match relative paths; builtin specs
require exact names.

It does not depend on `languageOptions`.

## Options

- `allowInFunctions` (`string[]`, default `[]`): names of dispatcher functions. A
  `dynamicInvocation` inside a function with one of these names, at any nesting depth, does not
  report. The same command outside that function still reports. `embeddedCommand` still reports
  inside these functions. Each use of the dispatcher stays visible at its call sites.
Project wrapper facts belong in shared settings, with no rule override. The former
`allowWrappers` option is rejected. It added checks rather than suppressing them:
move its list to shared settings to preserve those checks across all wrapper-following
rules. Use `allowInFunctions` or a justified ESLint disable comment for an actual allowance.
See [migration](../transparent-wrappers.md#migration).

```js
// eslint.config.js
{
  settings: { sh: { transparentWrappers: ['with-retry'] } },
  rules: {
    'sh/no-dynamic-invocation': [
      'error',
      { allowInFunctions: ['dispatch'] },
    ],
  },
}
```

Zsh's multi-name function declarations match any configured name after quote removal.
For example, `function one tw\o { "$@"; }` matches `allowInFunctions: ['two']`.

## Examples

### Incorrect

<!-- example: {"findings": 10, "messageIds": ["dynamicInvocation", "dynamicInvocation", "dynamicInvocation", "dynamicInvocation", "dynamicInvocation", "dynamicInvocation", "dynamicInvocation", "dynamicInvocation", "embeddedCommand", "embeddedCommand"]} -->
```sh
"$cmd" args               # the command word is a parameter expansion
${tool} x                 # same, braced
$(pick-tool) x            # the command is computed by a command substitution
"${cmd[@]}"               # array splat: the first element is the command
exec "$@"                 # exec runs its first argument
sudo -u deploy "$prog"    # sudo runs a dynamic target
echo "$("$cmd")"          # a dynamic command nested in a substitution
~/bin/tool x              # the path depends on $HOME
bash -c "$script"         # embeddedCommand: a string of shell code
sh -c 'make test'         # embeddedCommand, even for a literal string
```

With `settings: { sh: { transparentWrappers: ['with-retry'] } }`:

<!-- example: {"settings": {"sh": {"transparentWrappers": ["with-retry"]}}, "findings": 1, "messageIds": ["dynamicInvocation"]} -->
```sh
with-retry "$c"           # the wrapped command is dynamic
```

### Correct

```sh
ls -la "$dir"             # dynamic arguments are fine; the command is `ls`
time ls                   # time is transparent; it runs `ls`
nohup env FOO=1 make      # wrappers are followed to `make`
command -v "$tool"        # looks a name up; runs nothing
bash ./build.sh           # runs the literal script `./build.sh`
alias ll='ls -l'
ll                        # an alias name is a static command word
```

With `{ allowInFunctions: ['dispatch'] }` and
`settings: { sh: { transparentWrappers: ['with-retry'] } }`:

<!-- example: {"options": {"allowInFunctions": ["dispatch"]}, "settings": {"sh": {"transparentWrappers": ["with-retry"]}}} -->
```sh
dispatch() {
  "$@"                    # allowed inside the dispatcher
}
with-retry curl https://example.com   # with-retry runs `curl`
```

## When not to use it

Turn the rule off for scripts nobody needs to vouch for, where running a computed command is the
point, such as a generic task runner. Prefer `allowInFunctions` for one dispatcher function over
disabling the rule for the whole file, and prefer a line-level
`# eslint-disable-next-line sh/no-dynamic-invocation` with a reason over a file-level disable,
so new dynamic commands still report.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck has no equivalent. It treats a dynamic command word as legitimate shell, and only
warns about how it is written, such as unquoted expansions (SC2086) or a string used where an
array belongs (SC2089/SC2090). It can't express the policy that every command must be
statically enumerable, which is what makes a script reviewable as a whole.

Opaque executable syntax is exposed separately in the source command inventory.
This rule reports `opaqueExecutable` at the original opaque construct, including
inside `allowInFunctions` dispatcher scopes. That exemption permits computed
command words; embedded executable text still requires review.
