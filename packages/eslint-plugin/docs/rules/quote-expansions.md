# `sh/quote-expansions`

Require double quotes around a parameter expansion or command substitution in any word the shell
splits into fields and expands as a glob.

| Configs | Fixable      | Languages |
| ------- | ------------ | --------- |
| `recommended` (`warn`), `agent-authored` (`error`) | suggestions | `sh/sh` |

## Rule details

When a parameter expansion (`$var`, `${var}`, `$@`) or command substitution (`$(cmd)`,
`` `cmd` ``) is not inside double quotes, the shell splits its result on the characters in
`IFS` and then expands each piece as a glob pattern. With `file='my notes.txt'`, `rm $file`
removes `my` and `notes.txt`. With `pattern='*'`, `echo $pattern` lists the current directory.
Quoting the expansion (`rm "$file"`) keeps its result as one word, which is almost always what
the script means.

The rule reports each `ParamExp` and `CmdSubst` that is an unquoted part of a word in one of
these positions:

- a command word or argument of a simple command, including the operands of `[` / `test` and a
  bare declaration operand such as `local $names` or `export $vars`;
- a word in a `for … in` or `select … in` list;
- an element of an array literal without a key, such as `arr=($a)`;
- a redirection target other than a here-document: `> $out`, `< $(pick)`, and the here-string
  `<<< $x`, which bash split before version 4.4.

Each expansion is reported on its own, so `$a$b` reports twice. The rule does not report these
positions, which the shell does not split or glob:

- the operands of `[[ ]]`;
- the value of an assignment: `x=$y`, `local x=$y`, `declare x=$y`, `export x=$y`, a prefix
  assignment such as `LC_ALL=$loc sort`, and a keyed array element such as `arr=([k]=$v)`;
- the subject word and the patterns of a `case`;
- arithmetic: `$(( ))`, `(( ))`, `let`, and array indexes;
- the special parameters that always expand to one word without glob characters (`$#`, `$?`,
  `$$`, `$!`, `$-`), and length expansions such as `${#name}`;
- under `dialect: "bash"` and `dialect: "bats"`, the Bash variables that always hold an integer:
  `$RANDOM`, `$SECONDS`, `$LINENO`, `$PPID`, `$OPTIND`, and `$BASH_SUBSHELL`;
- here-document delimiters and bodies;
- expansions already inside double quotes, and an expansion nested inside another parameter
  expansion (`${a:-$b}` is judged as the outer expansion).

`"$@"` is clean. Unquoted `$@`, `$*`, and `${arr[@]}` report. An indirect expansion such as
`${!#}` (the last positional parameter) reports, because its value is arbitrary text.

The Bash integer variables are exempt only as a bare reference (`$RANDOM`, `${RANDOM}`); an
operator that substitutes other text (`${RANDOM/1/ }`) reports. Bash keeps each of them an integer
however a script assigns it or the environment supplies it, and each exists in every Bash from 3.2.
A digit in `IFS` splits these values, the same as `$?` and `$#`. They still report under
`dialect: "posix"`, where a shell such as dash treats them as ordinary variables. `$BASHPID`,
`$EPOCHSECONDS`, and `$SRANDOM` are not exempt: a Bash older than 4.0, 5.0, or 5.1 leaves them
unset, and an unset unquoted variable expands to no word at all. A script that unsets one of these
variables, or declares it `local`, removes its integer behavior; the rule does not detect that.
`$UID` and `$EUID` are not exempt either: Bash imports them verbatim from the environment, so
`env UID='a *' bash -c 'echo "[$UID]"'` prints `[a *]`, and an unquoted reference can split and
glob.

The rule decides from where the expansion is written, not from what it holds at run time. It does
no dataflow analysis, so `n=3; seq $n` reports even though `$n` can never split.

The positions are the same under every `languageOptions.dialect`, with one exception. Under
`dialect: "zsh"`, the rule does not report parameter expansions, because zsh neither splits nor
globs an unquoted parameter by default. It still reports command substitutions under zsh, because
zsh does split those. The rule does not detect a zsh script that turns on `SH_WORD_SPLIT` or
`GLOB_SUBST` (for example with `setopt sh_word_split`), so such a script gets no reports for its
unquoted parameters.

### Suggestion

The message says the expansion undergoes field splitting and pathname expansion. Field splitting
uses the characters in `IFS`, which are space, tab, and newline unless the script changes them.

Each report offers one suggestion: wrap the reported expansion, and only that part of the word, in
double quotes:

<!-- transform: {"kind": "suggestion"} -->

```sh
cp x$a"y" dest
# becomes
cp x"$a""y" dest
```

The rule never autofixes, because a
script can rely on splitting, for example `$CFLAGS` holding several compiler flags, and only its
author knows. A backquoted substitution whose text contains `"` or `\` is reported without a
suggestion: inside double quotes, `\` inside backquotes means something different, and POSIX
leaves `"` inside them undefined. Rewrite it as `"$(…)"` by hand.

## Options

This rule has no options.

```js
// eslint.config.js
{
  rules: {
    'sh/quote-expansions': 'warn',
  },
}
```

## Examples

### Incorrect

<!-- example: {"findings": 9} -->
```sh
rm $file                  # an argument: splits on spaces and globs
echo $(date)              # a command substitution argument
$cmd --version            # the command word splits too
[ $a = b ]                # `[` is a command; its operands are arguments
for f in $files; do :; done   # a for list
arr=($a)                  # an array literal element
echo hi > $out            # a redirection target
echo $@ $*                # unquoted $@ and $* split each argument again
```

### Correct

```sh
rm "$file"
echo "$(date)"
for f in "${files[@]}"; do :; done
[[ $a == $b ]]            # [[ ]] does not split its operands
x=$y                      # assignment values are not split
case $x in $pat) ;; esac  # case words and patterns are not split
echo $(( n + 1 )) $# $?   # arithmetic and single-word specials
sleep $RANDOM             # a Bash integer variable (dialect: bash)
cat <<EOF
$x is not split inside a here-document body
EOF
exec "$@"                 # "$@" keeps every argument intact
```

## When not to use it

Disable the rule if you run shellcheck and want to avoid double reports. This also drops
its checks in command-name position and `for … in` lists, which SC2086 does not report
(see below). For one line that relies on splitting on purpose, such as passing `$CFLAGS` to a
compiler, disable it on that line (`# eslint-disable-next-line sh/quote-expansions`) or rewrite
the value as an array (`"${cflags[@]}"`).

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

This rule is one of eslint-sh's
[deliberate overlaps with shellcheck](../shellcheck.md#deliberate-overlaps). It covers the same
problem as SC2086 (double quote to prevent globbing and word splitting), and SC2068 for unquoted
`$@`. It exists for teams that run eslint-sh without shellcheck, so that this common mistake is
still caught. **Disabling this rule when you run shellcheck avoids double reports**, but also
drops checks in command-name position (`$cmd arg`) and `for … in` lists (`for x in $LIST`),
which SC2086 never reports. The rule does not try to match SC2086's heuristics: shellcheck skips
some expansions it can prove are safe, such as a variable it saw assigned a number, and this rule reports them
because it does no dataflow analysis. That is why `recommended` enables it at `warn` instead of
`error`.
