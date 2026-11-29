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
`--password=$(cat f)` are the correct pattern. The plugin resolves each word in its AST position, so quoting that resolves to fixed text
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
with the `additionalPatterns` option.

Expect some false positives: a name such as `--token-type` still matches. Suppress a single false
positive with a disable comment that says why, or narrow the `patterns` option for your project.

## Diagnostic changes with sh-analysis 0.3

With `dialect: 'zsh'`, this command can now miss `secretFlag` even though Zsh passes the literal value `secret(.)`.

```zsh
unsetopt GLOB; printf '%s\n' --token secret(.)
```

The plugin has no per-command shell option state for this rule. The analyzer treats the parentheses as possible glob syntax even after Zsh disables filename generation.

With `dialect: 'posix'`, `'zsh'`, or `'mksh'`, this command can now miss `secretFlag`.

```sh
printf '%s\n' --token TOKEN=a:~/bin
```

The value is literal in dash, default Zsh, and mksh. In Zsh, `setopt MAGIC_EQUAL_SUBST` enables tilde expansion in this argument. The analyzer applies Bash's assignment-argument tilde rules without a dialect or option policy and treats the value as unresolved. [Zsh option reference](https://zsh.sourceforge.io/Doc/Release/Options.html#index-MAGIC_005fEQUAL_005fSUBST)

In Bash, the following script can now miss `secretFlag`. When Bash starts in `C.UTF-8`, it passes the literal UTF-8 value `é`. Bash parses the line before executing the assignment, so the escape can produce different bytes when the shell starts in `C`. The analyzer treats the value as locale-dependent.

```bash
LC_ALL=C.UTF-8; printf '%s\n' --token $'\u00e9'
```

## Options

- `patterns` (`string[]`). Regular-expression sources tested against each flag's
  name, without `=` or the value. They **replace** the default list. Each source is compiled
  with `iu` (Unicode, case-insensitive), like the default. An empty list removes all defaults. For example, `patterns: ['token']`
  catches `cli --TOKEN=abc`; capitals in a custom pattern also match lowercase flag names.
  See [regular-expression options](./README.md#regular-expression-options) for compilation and
  configuration errors, which name the rule, option index and source.

  Default: `["^(?!.*-(?:stdin|file)$)--?(?:access-|auth-?)?(?:password|passwd|token|secret|api-?key|auth(?:key|orization)?)(?![a-z])"]`.

- `additionalPatterns` (`string[]`, default `[]`). Sources added to `patterns`, or to the
  defaults when `patterns` is omitted. These also compile with `iu`. An empty addition changes
  nothing; overlapping patterns report each flag only once.

```js
// eslint.config.js
{
  rules: {
    'sh/no-secret-flags': [
      'error',
      // Keep the defaults and also catch --vault-pin (in any case).
      { additionalPatterns: ['^--vault-pin$'] },
    ],
  },
}
```

With this configuration, both `cli --token=abc` and `cli --VAULT-PIN=1234` report.
For a narrower base, `{ patterns: ['^--pin$'], additionalPatterns: ['^--vault-pin$'] }`
reports `--pin` and `--vault-pin`, and leaves `--token` alone. `{ patterns: [] }` checks no names;
adding `additionalPatterns` to it checks only those added patterns.

Regex syntax errors fail when this rule first runs on a file, naming the rule, option and
pattern. `--print-config` will not catch any regex syntax errors. See the
[shared compilation contract](./README.md#regular-expression-options).

### Matching examples

These examples use only this rule; `patterns` replaces the defaults. Option values below are JSON.

| Option value | Shell input | Findings |
| --- | --- | --- |
| `{"patterns":["token"]}` | `cli --TOKEN=abc` | 1 |
| `{"patterns":["TOKEN"]}` | `cli --token=abc` | 1 |
| `{"patterns":["token"]}` | `cli --other=abc` | 0 |
| `{"patterns":["^--\\p{Lu}+$"]}` | `cli --TOKEN=abc` | 1 |

### Patterns run against script-controlled text

`patterns` is tested against every flag name the linted script writes, and the script's author
chooses that text. When you lint scripts you do not control, a pattern with nested or overlapping
quantifiers can make the regular expression engine backtrack for a time that grows exponentially
with the name's length. Write anchored patterns with one level of repetition over a character class.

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
{ patterns: ['^(?:SECRET|TOKEN|PASSWORD)(?!.*_(?:_|$))(?:_[A-Z][A-Z_]*)?$'] }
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
