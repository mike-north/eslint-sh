# `sh/no-secret-flags`

Disallow secret-shaped command-line flags, such as `--password=` or `--token`, with a literal value.

| Configs                                   | Fixable      | Languages |
| ----------------------------------------- | ------------ | --------- |
| None yet; enable it in your `rules` block | not fixable  | `sh/sh`   |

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

This is a heuristic screen on flag names, not secret detection. The default pattern has no end
anchor, so any flag whose name starts with a listed word matches. Expect false positives on flags
like these:

- `git commit --author="Name <email>"` (`--author` starts with `auth`).
- `--password-file=/run/secrets/db` and `--token-file=…`, which name a file rather than a secret.
- `docker login --password-stdin registry.example.com`, where the next word is a positional
  argument rather than the flag's value.

Suppress a single false positive with a disable comment that says why, or narrow the `patterns`
option for your project.

## Options

- `patterns` (`string[]`, at least one entry). Regular-expression sources tested against each flag's
  name, without `=` or the value. They **replace** the default list. Each source is compiled
  case-insensitively, like the default. An invalid source fails config validation with an error that
  names the rule and the source.

  Default: `["^--?(password|passwd|token|secret|api-?key|auth)"]`.

```js
// eslint.config.js
{
  rules: {
    'sh/no-secret-flags': [
      'error',
      // Anchored names: no longer matches --author or --password-file.
      { patterns: ['^--?(password|passwd|token|secret|api-?key|auth)$'] },
    ],
  },
}
```

## Examples

### Incorrect

```sh
curl --token=abc123 https://api.example.com   # literal value in the same word
mysql --user=app --password hunter2            # literal value in the next word
sudo deploy --api-key='k-123'                  # quoting doesn't make it dynamic
```

### Correct

```sh
curl --token="$API_TOKEN" https://api.example.com   # dynamic value
mysql --password="$(pass show db/app)"              # command substitution
printf '%s' "$DB_PASSWORD" | db-cli --password -    # read from stdin
mytool --auth --verbose                             # valueless flag
DB_PASSWORD="$DB_PASSWORD" db-cli                   # passed through the environment
X="--token=abc"                                     # not a command argument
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
