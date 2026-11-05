# `sh/max-script-complexity`

Cap how many functions, how many levels of nesting and how many statements a single script may
contain, so that a machine-written script stays reviewable in one sitting.

| Configs          | Fixable     | Languages |
| ---------------- | ----------- | --------- |
| `agent-authored` | not fixable | `sh/sh`   |

## Rule details

A script that grows past what a reviewer can hold in their head cannot be vouched for, however
clean each line is. This rule enforces three independent limits. Each limit is reported **at most
once per file**, under its own message, and is skipped when set to `null`. A limit of `0` is a real limit: it allows none of that construct, so the first one reports.

- **Function count** (`maxFunctions`, default `20`): the number of function declarations in the
  file, at any depth. Reported at the file level (line 1), because no one declaration is to blame.
- **Nesting depth** (`maxNesting`, default `4`): every `if`, `for` (including `select`), `while`,
  `until`, `case`, subshell `( … )` and brace group `{ …; }` adds one level. Reported at the first
  construct whose depth is past the limit. An `elif` or `else` arm continues its `if` and adds no
  depth. A function's own body braces are the function's syntax, not a brace group, and functions,
  command substitutions and process substitutions add no depth.
- **Statement count** (`maxStatements`, default `300`): every statement anywhere in the file,
  because the limit bounds the script's overall size. That includes top-level statements, those in
  function bodies and in nested compound commands, and the statements in condition and header
  lists: in `if a; then :; fi` the `if`, the `a` and the `:` are three statements, and likewise the
  `a` in `while a; do …`. Statements inside command substitutions `$(…)` count too: in
  `x=$(echo a; echo b)` the assignment and the two `echo` statements are three statements. The operands of `&&`, `||` and `|` are not counted separately, so one
  pipeline or and-or list is one statement, and a function declaration is one statement plus those
  in its body. Reported at the first statement past the limit.

The rule inspects syntax only and has no autofix or suggestion: splitting a script is a human
decision.

## Options

An optional object; each field is a non-negative integer limit, `null` (switches that one limit off) or omitted (takes the default). `0` is a real limit, as in ESLint's `max-depth`, `max-params` and `max-statements`: `maxFunctions: 0` forbids function declarations.

- `maxFunctions` (default `20`): most function declarations allowed.
- `maxNesting` (default `4`): deepest control-structure nesting allowed.
- `maxStatements` (default `300`): most statements allowed.

```js
// eslint.config.js
{
  rules: {
    'sh/max-script-complexity': ['error', { maxFunctions: 10, maxNesting: 3, maxStatements: null }],
  },
}
```

## Examples

### Incorrect

With `{ maxNesting: 2 }`:

<!-- example: {"options": {"maxNesting": 2}, "findings": 1} -->
```sh
if [ -f a ]; then
  for f in *; do
    while read -r line; do # reported: nested 3 levels deep
      echo "$line"
    done < "$f"
  done
fi
```

With `{ maxFunctions: 1 }`:

<!-- example: {"options": {"maxFunctions": 1}, "findings": 1} -->
```sh
a() { :; }
b() { :; } # the file is reported on line 1: 2 functions
```

### Correct

With `{ maxNesting: 2 }`:

<!-- example: {"options": {"maxNesting": 2}} -->
```sh
if [ -f a ]; then
  echo one
elif [ -f b ]; then # an elif adds no depth
  for f in *; do
    echo "$f"
  done
fi

run() { # a function's own braces add no depth
  if true; then
    echo ok
  fi
}
```

## When not to use it

When your project does not hold a size policy for scripts, or when a generated script is
legitimately large. Disable one check by setting its limit to `null` rather than the whole rule.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck reports defects in individual commands and has no check that limits a script's size,
function count or nesting depth, so this rule overlaps none of its `SCxxxx` checks.
