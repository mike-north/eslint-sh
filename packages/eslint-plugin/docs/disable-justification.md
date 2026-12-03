# Require reasons for ESLint disable directives

Select the `sh/require-disable-justification` processor to require a written reason after
`--` on every block, same-line, and next-line disable directive in a shell file.
A justification must contain text beyond whitespace. One reason applies to the whole
comment, including a comma-separated list of rule IDs.
`eslint-enable` needs no reason. The processor uses the shell language's configured
`directivePrefix`.

```js
import sh from 'eslint-sh';

export default [
  {
    files: ['**/*.sh'],
    plugins: { sh },
    language: 'sh/sh',
    processor: 'sh/require-disable-justification',
  },
];
```

The processor reports an error at the comment after ESLint applies inline suppression and
checks for unused directives. A directive can still suppress the policy rule it names.
ESLint can still report and fix unused directives. The processor checks written
directives even when `linterOptions.noInlineConfig` prevents them from taking effect.

## Options

Use `createDisableJustificationProcessor({ rules })` to select which rule IDs need reasons.
Each entry is an exact rule ID or a literal prefix ending in `*`. For example, `policy/*`
matches every ID starting with `policy/`. A directive is in scope if it disables any
selected rule. A directive without rule IDs disables all rules, so it is in scope for any
nonempty selection. Omit `rules` to check all directives or use `[]` to select none.

```js
import sh, { createDisableJustificationProcessor } from 'eslint-sh';

export default [
  {
    files: ['**/*.sh'],
    plugins: { sh },
    language: 'sh/sh',
    processor: createDisableJustificationProcessor({ rules: ['policy/*', 'sh/no-eval'] }),
  },
];
```

## Examples

These comments need reasons with the default processor.

```sh
# eslint-disable
run_legacy_task
# eslint-enable

run_legacy_task # eslint-disable-line
# eslint-disable-next-line policy/no-legacy-task, sh/no-eval
run_legacy_task
```

This comment supplies a reason.

```sh
# eslint-disable-next-line policy/no-legacy-task -- The compatibility test exercises the legacy entry point.
run_legacy_task
```

Enable the processor per file group. ESLint selects one processor for a file, so a
file group that already uses a processor needs to choose which processor to apply.
