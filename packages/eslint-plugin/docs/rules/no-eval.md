# `sh/no-eval`

Disallow `eval`, and `source` or `.` of a path that is not a static literal, so that every line
of code a script runs can be reviewed before it runs.

| Configs | Fixable      | Languages |
| ------- | ------------ | --------- |
| `recommended`, `agent-authored` | not fixable | `sh/sh` |

Project wrapper facts are shared through
`settings: { sh: { transparentWrappers: ['with-retry'] } }`. This rule follows
those wrappers and the shared network wrapper; see [shared transparent wrappers](../transparent-wrappers.md).

## Rule details

A script you can review is a script whose code is all in front of you. Two constructs defeat
that by building the code to run at run time:

- **`eval`** re-parses its arguments as shell code when the line executes. The code a reviewer
  reads is a string, not commands. That holds even for `eval "literal"`: the literal is a second
  layer of shell parsing that no static tool, this linter included, treats as commands. So the
  rule reports **every** `eval`, whatever its arguments.
- **`source <path>` and `. <path>`** run another file in the current shell. When the path is
  only known at run time, a reviewer cannot tell which file, and so which code, runs.

The rule inspects every `CallExpr` (simple command), wherever it appears: top level, inside
functions, loops, conditionals, and command substitutions.

- **`eval`** (message `noEval`) is reported on the whole command. It is recognized as the
  command that actually runs after transparent wrappers are followed, so `command eval …`,
  `builtin eval …`, and `exec eval …` all report. `command -v eval` does not: it only looks
  `eval` up.
- **`source` / `.`** (message `dynamicSource`) is reported on its path word when that word is not
  static. A word is static only when its text is fully known from the source, with no parameter
  expansion, command substitution, tilde, glob, or brace expansion. So `source ~/lib.sh` reports,
  because `~` depends on `$HOME`. Words after the path are positional parameters for the sourced
  file and are not checked. Like `eval`, `source` and `.` are recognized as the command that
  actually runs after transparent wrappers are followed, so `command source "$p"` and
  `builtin . "$p"` report exactly as `source "$p"` does, and `command source ./static.sh` is
  clean. The path is the word right after the effective command.

The rule deliberately ignores:

- the word `eval` anywhere other than the command position (`echo eval`), and in comments;
- a command word that is itself dynamic (`"$cmd" args`), and command strings passed to another
  shell (`bash -c "$x"`, `sh -c …`).

The rule uses the selected shell dialect when analyzing command words.

## Options

This rule has no options.

```js
// eslint.config.js
{
  rules: {
    'sh/no-eval': 'error',
  },
}
```

## Diagnostic changes with sh-analysis 0.3

With `dialect: 'posix'`, `'zsh'`, or `'mksh'`, the path word in this example can now report `dynamicSource`.

```sh
. PATH=a:~/bin
```

The path is literal in dash, default Zsh, and mksh. In Zsh, `setopt MAGIC_EQUAL_SUBST` enables tilde expansion in this argument. The analyzer applies Bash's assignment-argument tilde rules without a dialect or option policy and treats the path as unresolved. [Zsh option reference](https://zsh.sourceforge.io/Doc/Release/Options.html#index-MAGIC_005fEQUAL_005fSUBST)

With `dialect: 'zsh'`, this command can now report `dynamicSource` even though Zsh uses the literal filename `file(.)`.

```zsh
unsetopt GLOB; . ./file(.)
```

The plugin has no per-command shell option state for this rule. The analyzer treats the parentheses as possible glob syntax even after Zsh disables filename generation.

In Bash, the following script can now report `dynamicSource`. When Bash starts in `C.UTF-8`, it reads `./é/lib.sh`. Bash parses the line before executing the assignment, so the escape can produce different bytes when the shell starts in `C`. The analyzer treats the path as locale-dependent.

```bash
LC_ALL=C.UTF-8; . ./$'\u00e9'/lib.sh
```

## Examples

### Incorrect

<!-- example: {"findings": 10, "messageIds": ["noEval", "noEval", "noEval", "noEval", "noEval", "dynamicSource", "dynamicSource", "dynamicSource", "dynamicSource", "dynamicSource"]} -->
```sh
eval "echo hi"            # eval, even of a literal string
eval "$cmd"               # eval of a value assembled at run time
command eval "$cmd"       # eval reached through the `command` wrapper
builtin eval "$cmd"       # eval reached through the `builtin` wrapper
exec eval "$cmd"          # eval reached through the `exec` wrapper
source "$DIR/lib.sh"      # the path depends on $DIR
. $(pick)                 # the path is computed by a command substitution
source ~/lib.sh           # the path depends on $HOME
command source "$p"       # source reached through the `command` wrapper
builtin . "$p"            # `.` reached through the `builtin` wrapper
```

### Correct

```sh
source ./lib.sh           # a literal relative path
. "/etc/profile"          # a quoted literal path
source ./lib.sh "$1"      # only the path word must be static
command source ./lib.sh   # a literal path stays clean behind a wrapper
echo eval                 # `eval` is an argument here, not a command
command -v eval           # looks `eval` up; never runs it
```

## When not to use it

Turn the rule off for a script whose purpose is to run generated code, for example a bootstrap
step that `eval`s the output of a tool like `ssh-agent -s` or `brew shellenv`, where the tool,
not the script, is the reviewed artifact. Prefer disabling it on that line
(`# eslint-disable-next-line sh/no-eval`) over disabling it for the whole file, so new uses
still report.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

This rule is one of eslint-sh's
[deliberate overlaps with shellcheck](../shellcheck.md#deliberate-overlaps). shellcheck flags
`eval` only in specific misuse patterns, such as SC2294 (`eval` on an array negates the benefit
of arrays), and flags `source` of a non-constant path as SC1090 because shellcheck cannot follow
it. Both treat these as hazards to work around. This rule treats them as a policy: code that
can't be statically reviewed doesn't ship, so it reports every `eval`, including the uses
shellcheck accepts. If you run shellcheck and only want its narrower checks, disable this rule.
