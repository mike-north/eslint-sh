# `sh/<rule-name>`

<!--
  Template for a built-in rule's docs page. Copy it to `docs/rules/<rule-name>.md`
  (the same name the rule is registered under in `src/rules/index.ts`), replace
  every `<...>` placeholder, and delete these comments. The rule's `meta.docs.url`
  already points at that path. A test fails if a registered rule has no page here,
  or a page here has no registered rule; this template is the only exception.
-->

<One sentence: what the rule reports, phrased as the policy it enforces.>

| Configs          | Fixable                                | Languages |
| ---------------- | -------------------------------------- | --------- |
| <`recommended`…> | <autofix / suggestions / not fixable> | `sh/sh`   |

## Rule details

<Why this policy matters for shell scripts, and exactly what the rule reports. Say which
node types or constructs it inspects and which it deliberately ignores. If the rule depends on
`languageOptions` (`dialect`, `shellVersion`), say how.>

## Options

<Each option: name, type, default, and effect. If the rule has no options, say so:>

This rule has no options.

```js
// eslint.config.js
{
  rules: {
    'sh/<rule-name>': ['error', { /* <options> */ }],
  },
}
```

## Examples

### Incorrect

```sh
# <code this rule reports, with a comment on each reported line saying why>
```

### Correct

```sh
# <code this rule accepts, including the edge cases it intentionally allows>
```

## When not to use it

<The situations where turning this rule off is the right call, for example a policy your
project does not hold, or another tool already enforcing it.>

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

<Name any shellcheck check (`SCxxxx`) this rule overlaps, and why this rule exists anyway, or
state that shellcheck has no equivalent and why it cannot express this policy.>
