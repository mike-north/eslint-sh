# `sh/no-secret-flags`

Disallow secret-shaped command-line flags, such as `--password=` or `--token`, with a literal value.

| Configs                                   | Fixable      | Languages |
| ----------------------------------------- | ------------ | --------- |
| `recommended` (warn), `agent-authored` (error) | not fixable | `sh/sh` |

## Rule details

A command's arguments are visible to every user on the machine: `ps` and `/proc/<pid>/cmdline`
show them while the command runs. A secret written as a literal flag value is also committed with
the script. This rule reports a flag whose name looks like it carries a secret when its value is
written literally.

The rule inspects the arguments of every simple command (`CallExpr`), after the command word. It
recognizes two forms:

- One word: `--token=abc`. The flag name is the text before the first `=`, and the value is the
  rest. An empty value (`--token=`) passes nothing and is not reported.
- Two words: `--token abc`. A flag word without `=` takes the next word as its value when that word
  is static, non-empty, and doesn't start with `-`. So a flag followed by another flag
  (`--auth --verbose`), by `-` (the usual "read from stdin" marker), or by nothing is valueless and
  not reported.

A value is literal only when its whole word is static. Any parameter expansion, command
substitution, or other dynamic part makes the value fine: `--token="$TOKEN"` and
`--password=$(cat f)` are the correct pattern. Static-ness is decided by the plugin's shared word
resolution (`ShellSourceCode#resolveWordText`), so quoting that resolves to fixed text
(`"--password"='hunter2'`) is still literal.

Only command arguments are matched. Assignment values (`X="--token=abc"`, `export`, `local`),
heredoc bodies, here-strings, `[[ … ]]` operands, and `case` patterns are never reported. Commands
behind wrappers are still checked, because their flags are arguments of the same command:
`sudo mysql --password=hunter2` reports.

This is a heuristic screen on flag names, not secret detection. The default pattern matches a
flag whose name, after its dashes, is a secret word: `password`, `passwd`, `token`, `secret`,
`api-key` (or `apikey`), `auth`, `authkey`, or `authorization`. The word may follow an `access-`
or `auth` qualifier (`--access-token`, `--auth-token`, `--authtoken`). It may be followed by a
digit (`--password2`, `--token1`) or by another `-segment` (`--secret-key`,
`--authorization-token`). The pattern leaves two kinds of name alone:

- Names ending in `-stdin` or `-file`, such as `--password-stdin`, `--password-file`, and
  `--token-file`. These flags read the secret from stdin or from a file, which are the alternatives
  this rule recommends. In `docker login --password-stdin registry.example.com`, the next word is a
  positional argument, not the flag's value.
- Names with a letter directly after the secret word, such as `--author` (`auth` + `or`),
  `--tokens`, and `--tokenizer` (`token` + a letter). These are longer words that only start
  with a secret word.

Other qualifiers aren't matched, so `--my-token` is not reported. A general prefix would also
match negations such as `--no-password`, which take no value. Add a project's own flag names
with the `patterns` option.

Expect some false positives: a name such as `--token-type` still matches. Suppress a single false
positive with a disable comment that says why, or narrow the `patterns` option for your project.

## Options

- `patterns` (`string[]`, at least one entry). Regular-expression sources tested against each flag's
  name, without `=` or the value. They **replace** the default list. Each source is compiled
  case-insensitively, like the default. An invalid source fails config validation with an error that
  names the rule and the source.

  Default: `["^(?!.*-(?:stdin|file)$)--?(?:access-|auth-?)?(?:password|passwd|token|secret|api-?key|auth(?:key|orization)?)(?![a-z])"]`.

```js
// eslint.config.js
{
  rules: {
    'sh/no-secret-flags': [
      'error',
      // Only these exact names, plus a project-specific flag.
      { patterns: ['^--?(password|token|api-?key)$', '^--vault-pin$'] },
    ],
  },
}
```

### Patterns run against script-controlled text

`patterns` is tested against every flag name the linted script writes, and the script's author
chooses that text. When you lint scripts you do not control, a pattern with nested or overlapping
quantifiers can make the regular expression engine backtrack for a time that grows exponentially
with the name's length. Write anchored patterns with one level of repetition over a character class.

The rule rejects a pattern that repeats a group which itself repeats (`*`, `+`, `{n,}` or `{n,m}`
with `m > 1` applied to such a group). It reports a configuration error naming the option when
ESLint loads the rule, so the lint run stops before any file is checked with it. The check is
conservative and does not catch every slow pattern: an alternation whose branches overlap under a
repetition, such as `^(A|AA)*$`, passes it, so avoid that form too.

```js
// Rejected: `([A-Z]+_?)*` repeats a group that already repeats, so a long
// name that does not match can take seconds.
{ patterns: ['^--([A-Z]+_?)*_KEY$'] }

// Safe rewrite: one repetition over a character class.
{ patterns: ['^--[A-Z0-9_]*_KEY$'] }
```

## Examples

### Incorrect

<!-- example: {"findings": 3} -->
```sh
curl --token=abc123 https://api.example.com   # literal value in the same word
mysql --user=app --password hunter2            # literal value in the next word
sudo deploy --api-key='k-123'                  # quoting doesn't make it dynamic
```

### Correct

```sh
curl --token="$API_TOKEN" https://api.example.com                          # dynamic value
mysql --password="$(pass show db/app)"                                     # command substitution
printf '%s' "$DB_PASSWORD" | db-cli --password -                           # read from stdin
printf '%s' "$REG_TOKEN" | docker login --password-stdin reg.example.com   # a -stdin flag
db-cli --password-file=/run/secrets/db                                     # a -file flag names a file
git commit --author="Jane <jane@example.com>"                              # --author is not --auth
mytool --auth --verbose                                                    # valueless flag
DB_PASSWORD="$DB_PASSWORD" db-cli                                          # passed through the environment
X="--token=abc"                                                            # not a command argument
```

## When not to use it

Turn it off when literal flag values in your scripts are never real secrets, for example
throwaway fixtures for a local test service, or when another secret scanner already covers the same
files and you don't want duplicate reports.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck has no equivalent check. It reports shell mistakes, not credential handling, and it has
no way to configure which flag names your project treats as secrets. This rule enforces that policy.
