---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Stop `sh/no-secret-flags` from reporting flags that only start with a secret word. The default pattern now skips names that end in `-stdin` or `-file`, such as `--password-stdin`, `--password-file`, and `--token-file`. These flags read the secret from stdin or a file, which is what the rule recommends. It also skips longer words such as `--author`, because the secret word has to end at a word boundary. `--auth-token` keeps reporting, and `--access-token` is now reported too. The new default is `^(?!.*-(?:stdin|file)$)--?(?:access-|auth-?)?(?:password|passwd|token|secret|api-?key|auth)(?![a-z0-9])`. A `patterns` option still replaces the default list entirely.
