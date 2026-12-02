# `sh/require-disable-justification`

Require a written reason when a shell script uses an ESLint disable directive.

| Configs       | Fixable     | Languages |
| ------------- | ----------- | --------- |
| None (opt-in) | not fixable | `sh/sh`   |

## Rule details

The rule reports at the comment for a block, same-line, or next-line disable without a
nonempty description after `--`. One reason applies to the whole comment, including a
comma-separated list of rule IDs. Re-enabling a rule with `eslint-enable` needs no reason.
The rule uses the file's configured `directivePrefix`.

Keep `sh/require-disable-justification` active where you want to check exceptions. ESLint
also applies suppressions to this rule, so a disable-all directive or a directive that
explicitly names this checker can suppress a finding at a comment it covers.

## Options

The optional `rules` array takes exact rule IDs and prefixes ending in `*`. For example,
`policy/*` matches every rule ID starting with `policy/`. A directive is in scope if it
disables any selected rule. Omit `rules` to check all rule IDs or use `[]` to select none.

```js
{
  rules: {
    'sh/require-disable-justification': ['error', { rules: ['policy/*', 'sh/no-eval'] }],
  },
}
```

## Examples

### Incorrect

<!-- example: {"findings": 3, "messageIds": ["missingJustification", "missingJustification", "missingJustification"]} -->

```sh
# eslint-disable sh/no-eval
eval "$legacy_config"
# eslint-enable sh/no-eval

eval "$legacy_config" # eslint-disable-line sh/no-eval
# eslint-disable-next-line sh/no-eval, sh/quote-expansions
eval $legacy_config
```

### Correct

```sh
# eslint-disable-next-line sh/no-eval -- The compatibility test exercises the legacy parser.
eval "$test_fixture"
```

<!-- example: {"options": {"rules": ["policy/*"]}} -->

```sh
# eslint-disable-next-line sh/no-eval
eval "$test_fixture"
```

## When not to use it

Enable the rule when your project expects authors to explain inline exceptions. It is
opt-in because projects differ on how they record exceptions.

## Relationship to shellcheck

ShellCheck has its own directives. This rule checks ESLint configuration comments.
