# `sh/no-secret-env-reads`

Disallow reading secret-shaped environment variables, such as `$GITHUB_TOKEN`, outside allowed sink commands.

| Configs          | Fixable     | Languages |
| ---------------- | ----------- | --------- |
| `agent-authored` (error) | not fixable | `sh/sh`   |

Project wrapper facts are shared through
`settings: { sh: { transparentWrappers: ['with-retry'] } }`. This rule follows
those wrappers and the shared network wrapper; see [shared transparent wrappers](../transparent-wrappers.md).

## Rule details

Once a secret is expanded into a command's arguments, every user on the machine can read it
through `ps` and `/proc/<pid>/cmdline`, and it tends to land in logs and `set -x` traces. This
rule reports a read of an environment variable whose name looks like it holds a secret.

The rule inspects every parameter expansion: `$NAME`, `${NAME}`, and the forms with operators such
as `${NAME:-x}`. A read is reported when the variable's name matches a pattern. The
default pattern is `(_TOKEN|_SECRET|_PASSWORD|_KEY)$`. It is case-sensitive, so lower-case shell
locals such as `cache_key` are not matched.

Four things are not reported:

- **Assignments.** `API_KEY=value` writes the variable; it is not a read.
- **An assignment prefix of a command that runs.** `TOKEN=$GITHUB_TOKEN tool` expands the secret
  into the child's environment, not its argv. This is the recommended pattern, and the message
  suggests it. The read must sit directly in the prefix value: `T=$(echo "$GITHUB_TOKEN") tool`
  reports, because the `echo` command reads it. A bare assignment with no command
  (`TOKEN=$GITHUB_TOKEN`) and `export TOKEN=$GITHUB_TOKEN` still read the variable and report.
- **Expansions that never yield the value.** A length, `${#API_KEY}`, expands to a number. An
  alternate value, `${API_KEY:+word}` or `${API_KEY+word}`, expands to `word` when the variable is
  set and to nothing otherwise. Neither puts the secret in argv, logs, or traces. A read written
  inside `word` is reported on its own: `${GH_TOKEN:+-H "Authorization: $GH_TOKEN"}` reports the
  inner `$GH_TOKEN`.
- **Arguments of an allowed sink.** A command named in `allowedSinks` may read a secret. The
  command is resolved through transparent wrappers (`sudo vault …` is `vault`), and a command run
  by path matches by basename.

Only arguments actually passed after the final resolved sink command receive this
exemption. Wrapper-owned options and operands are checked normally. With an approved
`sink` and `settings: { sh: { transparentWrappers: [{ names: ['with-retry'], argFlags: ['--log'] }] } }`,
`with-retry --log "$API_TOKEN" sink` reports, while
`with-retry --log audit.log sink "$API_TOKEN"` stays clean. Likewise, the secret in
`env -u "$API_TOKEN" sink` is owned by `env`, so approving `sink` does not exempt it.

Matching is a name pattern, not secret detection.

### Expected false positives

The rule is a heuristic screen. Expect reports in these classes, and suppress them with a disable
comment that says why, narrow `patterns`, or list the command in `allowedSinks`:

- Names that end in a secret-shaped suffix but hold nothing secret, such as `CACHE_KEY`,
  `PRIMARY_KEY`, or `SORT_KEY`.
- Presence checks such as `[ -n "${API_KEY:-}" ]`. The test command never reaches argv, but the
  value is expanded, and a `set -x` trace prints it. `[ -n "${API_KEY+set}" ]` checks presence
  without expanding the value.
- Reads that copy the secret into another variable (`KEY=$API_KEY`), which the rule cannot follow.
- Reads by a command you have already vetted but not listed in `allowedSinks`.

### Expected false negatives

The rule matches parameter expansions only. These reads are not reported:

- Arithmetic reads, such as `$((A_KEY+1))` and `(( A_KEY > 0 ))`, where the variable is named
  without a `$`.

## Options

- `patterns` (`string[]`). Regular-expression sources tested against each
  variable's name. They **replace** the default list; an empty list removes all defaults. Sources use `u` (Unicode, case-sensitive):
  `patterns: ['token']` does not catch `$GITHUB_TOKEN`, while `patterns: ['TOKEN']` does.
  Lowercase names such as `$sort_key` do not match the uppercase default patterns.
  See [regular-expression options](./README.md#regular-expression-options) for compilation and
  configuration errors, which name the rule, option index and source.

  Default: `["(_TOKEN|_SECRET|_PASSWORD|_KEY)$"]`.

- `additionalPatterns` (`string[]`, default `[]`). Sources added to `patterns`, or to the
  defaults when `patterns` is omitted. These also compile with `u` and match exact case.
  An empty addition changes nothing; overlapping patterns report each read only once.

- `allowedSinks` (`string[]`). Command names whose own arguments may read a secret-shaped variable. Wrapper-owned
  operands are not exempt.

  Default: `[]`.

```js
// eslint.config.js
{
  rules: {
    'sh/no-secret-env-reads': [
      'error',
      { allowedSinks: ['vault', 'gh'], additionalPatterns: ['_PAT$'] },
    ],
  },
}
```

With this configuration, both `echo "$GITHUB_TOKEN"` and `echo "$ACCESS_PAT"` report;
`echo "$access_pat"` stays clean. `{ patterns: ['^PIN$'], additionalPatterns: ['_PAT$'] }`
reports `$PIN` and `$ACCESS_PAT`, and leaves `$GITHUB_TOKEN` alone. `{ patterns: [] }` checks no names;
adding `additionalPatterns` to it checks only those added patterns. A lowercase addition
`['token']` does not catch `$GITHUB_TOKEN`; flag patterns use different case semantics.

Regex syntax errors fail when this rule first runs on a file, naming the rule, option and
pattern. `--print-config` will not catch any regex syntax errors. See the
[shared compilation contract](./README.md#regular-expression-options).

### Matching examples

These examples use only this rule; `patterns` replaces the defaults. Option values below are JSON.

| Option value | Shell input | Findings |
| --- | --- | --- |
| `{"patterns":["token"]}` | `echo "$GITHUB_TOKEN"` | 0 |
| `{"patterns":["TOKEN"]}` | `echo "$GITHUB_TOKEN"` | 1 |
| `{}` | `echo "$sort_key"` | 0 |
| `{"patterns":["^\\p{Lu}+$"]}` | `echo "$TOKEN"` | 1 |
| `{"patterns":["^\\p{Lu}+$"]}` | `echo "$token"` | 0 |

### Patterns run against script-controlled text

`patterns` is tested against every variable name the linted script expands, and the script's author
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
{ patterns: ['^([A-Z]+_?)*_KEY$'] }

// Safe rewrite: one repetition over a character class.
{ patterns: ['^[A-Z0-9_]*_KEY$'] }
```

## Examples

### Incorrect

<!-- example: {"findings": 3} -->
```sh
echo "$API_KEY"                      # expands the secret into argv and output
curl -H "Authorization: $AUTH_TOKEN" https://x   # argv is world-readable
[[ -z $DB_PASSWORD ]] && exit 1      # a read, even though only tested
```

### Correct

```sh
TOKEN=$GITHUB_TOKEN tool             # passed to the child's environment
API_KEY=abc123                       # an assignment, not a read
echo "$cache_key"                    # not matched by the default pattern
[ -n "${API_KEY+set}" ]              # checks presence without expanding the value
```

With `allowedSinks: ['vault']`:

<!-- example: {"options": {"allowedSinks": ["vault"]}} -->
```sh
vault login "$VAULT_TOKEN"          # an allowed sink
```

## When not to use it

Turn it off when your scripts run in an environment where argv and logs are not observable by
others and you accept the exposure, or when another secret scanner already covers the same files.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck has no equivalent check. It reports shell mistakes, not credential handling, and it has
no notion of which variable names your project treats as secrets or which commands may receive
them. This rule enforces that policy.
