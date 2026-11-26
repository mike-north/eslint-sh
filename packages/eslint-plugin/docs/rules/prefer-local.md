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
- Assignments in a background job, such as `x=1 &` or `{ x=1; } &`, are isolated from the enclosing function.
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
  `u` flag (Unicode, case-sensitive), that exempts every name it matches. A value that is not a valid regular expression is a
  configuration error. Setting it replaces the default, so `allowPattern: '^g_'` stops exempting
  UPPER_CASE names. For example, `'^g_'` exempts `g_cache` but not `G_cache`.
  See [regular-expression options](./README.md#regular-expression-options) for the shared
  compilation and configuration-error contract.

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

Regex syntax errors fail when this rule first runs on a file, naming the rule, option and
pattern. `--print-config` will not catch any regex syntax errors. See the
[shared compilation contract](./README.md#regular-expression-options).

### Matching examples

These examples use only this rule; a finding means the assignment needs `local`.
Option values below are JSON.

| Option value | Shell input | Findings |
| --- | --- | --- |
| `{"allowPattern":"^g_"}` | `f(){ g_cache=1; }` | 0 |
| `{"allowPattern":"^g_"}` | `f(){ G_cache=1; }` | 1 |
| `{"allowPattern":"^\\p{Lu}+$"}` | `f(){ CACHE=1; }` | 0 |
| `{"allowPattern":"^\\p{Lu}+$"}` | `f(){ cache=1; }` | 1 |

### Patterns run against script-controlled text

`allowPattern` is tested against every variable name the linted script assigns in a function, and
the script's author chooses that text. When you lint scripts you do not control, a pattern with
nested or overlapping quantifiers can make the regular expression engine backtrack for a time that
grows exponentially with the name's length. Write anchored patterns with one level of repetition
over a character class.

The rule rejects the most common accident: a pattern that repeats a group which itself repeats
(`*`, `+`, `{n,}` or `{n,m}` with `m > 1` applied to such a group). It is not a proof that an
accepted pattern is safe. Review every pattern you accept as if the guard were not there.

**What it does not catch.** These pass the check and can still be slow on a long name. Timings are
from Node 24 on a busy laptop and vary by machine; the shape of the growth is what matters.

- Alternation branches that overlap under a repetition grow exponentially. `^([A-Z]|[A-Z0-9])+_KEY$`
  took about 0.4 s on a 24-character name, 1.2 s at 26 and 4.7 s at 28. `(a|a)+$` took 1.6 s at
  24 characters and 6.4 s at 26. `^(A|AA)*$` is the same shape.
- Adjacent quantifiers that can match the same text grow polynomially. `.*.*.*x` took 0.5 s on a
  255-character name and 0.9 s at 300; each extra `.*` raises the exponent. Nothing bounds the length
  of a name or flag in a script, so a long enough one is slow.

**What it rejects that is in fact linear.** The check does not look at what the repeated group can
match, so it also refuses some patterns that are safe, such as `(a*b)*`,
`^(?:[a-z]+-)*[a-z]+$` and `^(?:SECRET|TOKEN|PASSWORD)(?:_[A-Z]+)*$`. A rewrite without the nesting
exists for some of these and not for others, so if you cannot rewrite a pattern exactly, loosen it to
the character class you mean. The last one can be rewritten exactly with a lookahead
(it accepts the same names; compared on every suffix of up to seven characters over `A`, `_`, `a`
and `1` after `SECRET`, `TOKEN` and `PASSWORD`):

```js
{ allowPattern: '^(?:SECRET|TOKEN|PASSWORD)(?!.*_(?:_|$))(?:_[A-Z][A-Z_]*)?$' }
```


**When you see the error.** The error is thrown from the rule's `create()`, which ESLint calls for
each file it lints, so the check does not run when the config is loaded. ESLint stops the run at the
first file it lints with the rule enabled and prints "Error while loading rule" followed by
"Occurred while linting <that file>" and a stack trace, and exits with code 2. A run that lints no
file with the rule enabled never sees it.

The accident the check is for, and its fix:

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
