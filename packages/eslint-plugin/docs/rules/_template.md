# `sh/<rule-name>`

<!--
  Template for a built-in rule's docs page. Copy it to `docs/rules/<rule-name>.md`
  (the same name the rule is registered under in `src/rules/index.ts`), replace
  every `<...>` placeholder, and delete these comments. The rule's `meta.docs.url`
  already points at that path. A test fails if a registered rule has no page here,
  or a page here has no registered rule; this template is the only exception.

  Examples are executed. Every `sh` fence under `### Incorrect` must make this rule report
  at least one finding, and every one under `### Correct` must report none, when linted with
  only this rule enabled through the built plugin. A fence that needs options, a dialect or
  a declaration convention says so in an HTML comment on the line above it. The comment is
  the opening "angle bracket, bang, two hyphens", the word `example:`, a JSON object such as
  `{"options": {"maxNesting": 2}, "dialect": "bash"}`, then the usual closing. See any
  existing page, e.g. `max-script-complexity.md`, for the exact spelling.

  Keys: `options` (the rule's options value), `dialect`, `minBashVersion`, `convention`
  (`"commentPragma"`) and `filename`. Under `### Incorrect` you may also state what the prose
  claims exactly: `findings` (a count), `messageIds` (in report order), `output` (the source
  after autofix) and `suggestionOutputs`. A typo in the annotation fails the test.

  A before/after pair shown elsewhere on the page (a suggestion or autofix result) goes in a
  fence with a `# becomes` line between the two, under a comment spelled like the one above
  but with `transform:` and a `"kind"` of `"suggestion"` or `"fix"` (see `quote-expansions.md`).

  The first table's `Configs` and `Fixable` cells are checked against the presets and the
  rule's `meta`: start `Fixable` with `not fixable`, `suggestions` or `autofix`.
-->

<One sentence: what the rule reports, phrased as the policy it enforces.>

| Configs          | Fixable                                | Languages |
| ---------------- | -------------------------------------- | --------- |
| <`recommended`…> | <autofix / suggestions / not fixable> | `sh/sh`   |

## Rule details

<Why this policy matters for shell scripts, and exactly what the rule reports. Say which
node types or constructs it inspects and which it deliberately ignores. If the rule depends on
`languageOptions` (`dialect`, `minBashVersion`), say how.>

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
