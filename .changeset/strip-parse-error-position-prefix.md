---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Fatal parse-error lint messages no longer embed a duplicated `path:line:col:` prefix in the
message text. mvdan/sh's formatted error string already carries that prefix, but ESLint separately
renders the same position from the lint message's `line`/`column` fields — the prefix was
appearing twice and, for absolute file paths, exposing the sandbox-absolute path a second time
inside the message body. The reported `line`/`column` are unchanged; only the message text is
cleaned up.
