# `sh/require-tty-guard`

Require interactive commands such as `read` and `select` to be guarded by a `[ -t 0 ]` test, or to
have their input supplied explicitly.

| Configs          | Fixable                      | Languages |
| ---------------- | ---------------------------- | --------- |
| `agent-authored` | suggestions (wrap in a guard) | `sh/sh`   |

## Rule details

A prompt that waits on the terminal hangs forever when a script runs without one: in CI, from
cron, or from an agent's tool call. In automation it also reads whatever happens to be on stdin.
This rule reports `read` and `select` (and any command you add with `additionalCommands`) that are not
guarded.

The check is **purely syntactic**. The rule never follows data or control flow, so what it treats
as guarded is exactly the following.

A command is guarded by a test when it is:

- lexically inside the `then` or `else` body of an `if` whose condition contains a TTY test, or
- on the right of an `&&` whose left side contains a TTY test (`[ -t 0 ] && [ -n "$X" ] && read x`).

A TTY test is `[ -t 0 ]`, `test -t 0` or `[[ -t 0 ]]`. Only file descriptor `0` counts, and the
test may sit anywhere in the condition: `[ ! -t 0 ]` is also recognized as a TTY test, because
the rule does not interpret negation.

A command has its input supplied explicitly, and is not reported, when:

- it, or any statement that encloses it, redirects fd 0 from a file, here-document or
  here-string (`read x < file`, `read x <<< "$v"`, `while read l; do …; done < file`), or from
  a known nonzero descriptor (`read x <&3`), or closes fd 0 (`read x <&-`). In the `zsh` and
  `mksh` dialects, a target that resolves to `p` takes input from the coprocess (`read x <&p`).
  A computed duplication target can still refer to stdin;
- it is on the right of a pipe (`echo a | read x`, `cat f | while read l; do …; done`);
- it is inside a `coproc`, which reads its own input pipe;
- it is Bash or Zsh `read -u N` with a known nonzero final descriptor, or mksh
  `read -uN` with a known nonzero attached descriptor. Bash accepts zero padding
  and leading whitespace in a `read -u` descriptor. The rule can step past a
  Bash prompt option whose argument is guaranteed to produce one field, as in
  `read -p "$prompt" -u 3 answer`.
- it is mksh or Zsh `read -p`, which reads from the coprocess. In mksh, `read -up`
  also selects the coprocess. In Bash and dash, `-p` supplies a prompt.


### Limits

The rule is honest about what it cannot see:

- **A guard in a calling function is not seen.** If `ask() { read x; }` is only ever called as
  `[ -t 0 ] && ask`, the `read` is still reported.
- **Early exits are not seen.** `[ -t 0 ] || exit 1` followed by `read x` does not guard the
  `read`; neither does a guard in an earlier statement, a `||` list, or a `while` condition.
- **Negation is not interpreted.** `if [ ! -t 0 ]; then read x; fi` counts as guarded.
- **Variables are not tracked.** `is_tty=$([ -t 0 ] && echo 1)` is not a guard.
- **Command names are read as written.** A command reached through a wrapper (`command read x`)
  or with a dynamic name is not matched.
- A CR on a delimiter-like heredoc line can make the guard suggestion end inside the body.

Zsh `read -k` and `read -q` can open the terminal even when stdin is redirected. An explicit descriptor or coprocess option supplies input instead.

The guard test replaces the current exit status and pipeline status. The rule withholds the
wrapper when it sees a reference to `$?`, Bash's `PIPESTATUS`, or Zsh's `status` or
`pipestatus` in the statement or its redirections, including expanding here-documents.
It also withholds the wrapper for Bash indirect parameter expansions that can read status.

An unresolved descriptor duplication such as `read answer 0<&"$fd"`, an unsupported
input target such as `read answer 0<&foo`, or an unresolved option word such as
`read "$arg" answer` can still report. The rule withholds the wrapper because the command
could read from an alternate descriptor or fail while setting up input. It also withholds
the wrapper when a known or unresolved option can fail before input is read,
when a final `-u 0` follows a nonzero descriptor that Bash checks first, or
when a duplication target is invalid for the dialect. For example, dash and
mksh reject `0<&00`, and Bash rejects `read -t nope -u 00 answer`.

## Options

- `commands` (`string[]`, default `['read', 'select']`): the interactive commands to check. A
  configured list **replaces** the default, as with `sh/require-network-wrapper`; include `read`
  and `select` to keep them. An empty list removes all defaults. `select` is parsed as a loop, not a command, and is checked whenever
  the list contains `select`.

- `additionalCommands` (`string[]`, default `[]`): commands added to `commands`, or to
  `read` and `select` when `commands` is omitted. An empty addition changes nothing;
  overlapping names report only once.

```js
// eslint.config.js
{
  rules: {
    'sh/require-tty-guard': ['error', { additionalCommands: ['confirm'] }],
  },
}
```

This configuration checks `read`, `select` and `confirm`.
`{ commands: ['ask'], additionalCommands: ['confirm'] }` checks `ask` and `confirm`,
leaving `read` and `select` alone. `{ commands: [], additionalCommands: ['confirm'] }`
checks only `confirm`.

## Suggestion

The rule offers one suggestion per report: wrap the statement in `if [ -t 0 ]; then … fi`:

<!-- transform: {"kind": "suggestion"} -->

```sh
read name
# becomes
if [ -t 0 ]; then read name; fi
```

A multi-line statement that starts its own line is wrapped on lines of its own. Anywhere else the
wrapper goes around it in place, because an earlier command on the line may have opened a
here-document whose body begins at the next line break; a line break goes before `fi` only when the
statement ends in a here-document of its own. A statement whose here-document opener shares its
line with another command (`read x 3<<EOF; echo hi`, or a trailing comment) gets no suggestion: the
statement's source runs on to the terminator, so wrapping it would pull that command into the guard
and it would run only on a terminal. A statement run in the background (`read x &`)
gets no suggestion, because wrapping it would change what is backgrounded. A statement whose exit
status steers control flow (an `if`/`while`/`until` condition, or an operand of `&&` or `||`) is
reported without a suggestion too: the wrapper would exit 0 when there is no terminal, which
changes which way the construct goes. The suggestion is
never applied by `--fix`; whether the script should skip the prompt or fail when there is no
terminal is your decision.

## Examples

### Incorrect

<!-- example: {"findings": 4, "messageIds": ["unguardedInteractive", "unguardedInteractive", "unguardedInteractive", "unguardedInteractive"]} -->
```sh
read name                      # waits on stdin with no terminal check
read -p "Name: " name          # a prompt does not make it safe
select opt in a b; do :; done  # select reads the terminal too
[ -t 0 ] || read x             # `||` is not a guard
```

### Correct

```sh
if [ -t 0 ]; then read name; fi
[ -t 0 ] && read -p "Name: " name
read name < answers.txt
read name <<< "$default"
cat answers.txt | while read -r line; do :; done
read -u 3 name                 # from descriptor 3, not stdin
```

## When not to use it

Turn the rule off for scripts that are interactive by definition and never run unattended, such
as a local setup wizard.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck has no equivalent check: it does not report a `read` that can run without a terminal.
Its `read` diagnostics (for example SC2162, `read` without `-r`) concern how input is parsed, not
where it comes from.
