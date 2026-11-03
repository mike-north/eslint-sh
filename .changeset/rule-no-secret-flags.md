---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add the `sh/no-secret-flags` rule. It reports a secret-shaped command-line flag with a literal value, such as `--token=abc` or `--password hunter2`, because any user can read a command's arguments with `ps` and the value is committed with the script. A dynamic value (`--token="$TOKEN"`, `--password=$(cat f)`) and a flag with no value (`--auth --verbose`) are fine. The default flag pattern is `^(?!.*-(?:stdin|file)$)--?(?:access-|auth-?)?(?:password|passwd|token|secret|api-?key|auth(?:key|orization)?)(?![a-z])`, matched case-insensitively. The `patterns` option replaces it with your own regex sources, and an invalid source fails config validation. The rule is not in any preset yet; enable it with `'sh/no-secret-flags': 'warn'`.
