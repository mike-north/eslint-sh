---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add `sh/no-secret-env-reads`, which reports reads of secret-shaped environment variables (names ending in `_TOKEN`, `_SECRET`, `_PASSWORD` or `_KEY`) outside an allow-list of sink commands. Passing the secret to a child as an assignment prefix (`TOKEN=$GITHUB_TOKEN tool`) is clean. The `patterns` and `allowedSinks` options configure it. It is enabled at `error` in `sh.configs['agent-authored']`.
