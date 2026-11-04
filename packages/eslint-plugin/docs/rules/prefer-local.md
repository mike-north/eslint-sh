# `sh/prefer-local`

Require variables assigned inside a function to be declared `local`, so a function does not
overwrite globals its callers rely on.

| Configs          | Fixable | Languages |
| ---------------- | ------- | --------- |
| `agent-authored` | autofix | `sh/sh`   |

## Rule details

Shell variables are global by default. A helper that assigns `i`, `tmp` or `result` silently
overwrites the same-named variable of its caller, and of the caller's caller, because shell scoping
is dynamic. This rule reports an assignment inside a function body to a name that the function did
not declare `local`, `declare` or `typeset`.

What the rule treats as an assignment:

- A plain assignment statement: `x=1`, `x+=1`, `x=$(cmd)`. An assignment that prefixes a command
  (`x=1 cmd`) only changes that command's environment and is not reported.
- The variables `read` assigns: `read x`, `read -r a b`, `read -a arr`. The rule skips `read`'s
  options and their arguments (`-p "prompt: "`, `-d ''`, `-n 3`, …). A target that is not static
  (`read "$name"`) is not guessed at.
- The loop variable of `for x in …` and `select x in …`.

What the rule does not report:

- A name declared `local`, `declare` or `typeset` **earlier** in the function. A declaration after
  the assignment does not cover it.
- A name assigned at top level **before** the function is defined. The rule treats it as an
  intentional global that the function is meant to share.
- A name declared global on purpose: `export x=…`, `readonly x=…`, `declare -g x=…`,
  `typeset -g x=…`.
- A name listed in `allow`, or matched by `allowPattern`. By default `allowPattern` is
  `^[A-Z][A-Z0-9_]*$`, so UPPER_CASE names, which scripts conventionally use for globals, are
  allowed.
- Anything in a subshell `( … )`, a command substitution `$( … )` or a process substitution, and
  functions whose body is a subshell (`f() ( … )`): those run in a child process, so nothing leaks.
- Anything in a pipeline element, such as `echo hi | read x` or `ls | while read -r line; do …; done`.
  Pipeline elements run in subshells, so the assignment is lost rather than leaked. The exception is
  a file that enables `shopt -s lastpipe` (anywhere in the file): the **last** element of each
  pipeline then runs in the current shell, and the rule checks it like any other statement. Earlier
  elements are still skipped.

Each function is its own scope. A function defined inside another function is checked on its own.
Only the **first** assignment to a name in a function is reported, since one declaration covers the
rest.

`local` is not part of POSIX, so under `languageOptions: { dialect: 'posix' }` the rule reports
nothing.

**Autofix.** The fix inserts one `local <name> <name> …` statement as the first statement of the
function body, naming every name the function leaks, and leaves the assignments untouched:

```sh
# before
f() {
  out=$(compute)
}

# after
f() {
  local out
  out=$(compute)
}
```

The fix does not rewrite `out=$(compute)` into `local out=$(compute)` on purpose. `local` is a
command, so its exit status is its own, not that of `compute`: `local out=$(false)` succeeds, and
`set -e` or `|| handle_error` never sees the failure (shellcheck SC2155). A separate declaration
keeps the assignment's exit status intact.

The fix declares a variable that was global. If the function _reads_ the global before assigning it
(`count=$((count + 1))`), declaring it `local` makes that read see an empty value instead, so
review the function before accepting the fix. Every report in a function carries the same fix, a
single `local` declaring all of the function's reported names, so `eslint --fix` settles the
function in one pass however many names it leaks (`a` then `b` becomes `local a b`). Fixes that
insert at the same point conflict, and ESLint applies one per pass and stops after 10, which is why
one fix per name would leave a function with more than 10 names unfixed. The declaration therefore
also covers a name whose report a user suppressed with a directive, so review the function if you
suppress a name in it. Each report, message and suggestion is still per name. A function whose body
is not a `{ … }` block (`f() if …; fi`) is reported without a fix.

## Options

This rule takes one options object:

- `allow` (`string[]`, default `[]`): variable names that may be assigned in a function without
  `local`.
- `allowPattern` (`string`, default `"^[A-Z][A-Z0-9_]*$"`): a regular expression, compiled with the
  `u` flag, that exempts every name it matches. A value that is not a valid regular expression is a
  configuration error. Setting it replaces the default, so `allowPattern: '^g_'` stops exempting
  UPPER_CASE names.

```js
// eslint.config.js
{
  rules: {
    'sh/prefer-local': ['error', {
      allow: ['result'],
      allowPattern: '^[A-Z][A-Z0-9_]*$',
    }],
  },
}
```

### Patterns run against script-controlled text

`allowPattern` is tested against every variable name the linted script assigns in a function, and
the script's author chooses that text. When you lint scripts you do not control, a pattern with
nested or overlapping quantifiers can make the regular expression engine backtrack for a time that
grows exponentially with the name's length. Write anchored patterns with one level of repetition
over a character class.

The rule rejects a pattern that repeats a group which itself repeats (`*`, `+`, `{n,}` or `{n,m}`
with `m > 1` applied to such a group). It reports a configuration error naming the option when
ESLint loads the rule, so the lint run stops before any file is checked with it. The check is
conservative and does not catch every slow pattern: an alternation whose branches overlap under a
repetition, such as `^(A|AA)*$`, passes it, so avoid that form too.

```js
// Rejected: `([A-Z]+_?)*` repeats a group that already repeats, so a long
// name that does not match can take seconds.
{ allowPattern: '^([A-Z]+_?)*_KEY$' }

// Safe rewrite: one repetition over a character class.
{ allowPattern: '^[A-Z0-9_]*_KEY$' }
```

## Examples

### Incorrect

<!-- example: {"findings": 3, "messageIds": ["preferLocal", "preferLocal", "preferLocal"]} -->
```sh
f() {
  tmp=$(mktemp) # reported: tmp is global
  read line     # reported: read assigns line
  for i in 1 2 3; do # reported: i is global
    :
  done
}
```

<!-- example: {"findings": 1} -->
```sh
f() {
  x=1 # reported: the local comes after the assignment
  local x
}
```

### Correct

```sh
f() {
  local tmp line i
  tmp=$(mktemp)
  read line
  for i in 1 2 3; do
    :
  done
}
```

```sh
verbose=0 # assigned at top level before the function: an intentional global
f() {
  verbose=1
  COUNT=2        # UPPER_CASE is allowed by default
  declare -g seen=1
  export LEVEL=3
  x=1 some-command # only the command's environment
}
```

## When not to use it

Turn this rule off for scripts that target POSIX `sh` (it is already inert there), or for scripts
that deliberately communicate through lower-case globals and don't want to list each one in
`allow`. Within a few functions, a directive comment can mark an intentional global.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck has no check for variables that leak out of a function. Its nearest checks are about
`local` itself: SC2155 flags `local x=$(cmd)` because it hides the command's exit status, which is
why this rule's fix declares the variable on a separate line, and SC2168 flags `local` outside a
function. This rule enforces the policy that function variables are declared `local` in the first
place.
