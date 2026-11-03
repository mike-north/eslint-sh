---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Stop `sh/no-secret-flags` from reporting flags that only start with a secret word. The default pattern now skips names that end in `-stdin` or `-file`, such as `--password-stdin`, `--password-file`, and `--token-file`. These flags read the secret from stdin or a file, which is what the rule recommends. It also skips names with a letter directly after the secret word, such as `--author`, `--tokens`, and `--tokenizer`. A digit or a `-segment` after the secret word still reports (`--password2`, `--secret-key`), and `--authkey`, `--authorization`, and `--auth-token` keep reporting. `--access-token` is now reported too. The new default is `^(?!.*-(?:stdin|file)$)--?(?:access-|auth-?)?(?:password|passwd|token|secret|api-?key|auth(?:key|orization)?)(?![a-z])`. A `patterns` option still replaces the default list entirely.
