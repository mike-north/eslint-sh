---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add the `sh/shebang-matches-dialect` rule, enabled at `error` in `sh/recommended`. It reports the shebang (line 1) when it names a POSIX shell (`sh`, `dash`, `ash`, directly or through an absolute-path `env`) while `languageOptions.dialect` is `bash`, or names `bash` while the dialect is `posix`. The message tells you to set `languageOptions.dialect` for those files, with a config snippet, or to change the shebang. A file with no shebang, or a matching pair such as `#!/usr/bin/env bash` under `bash`, is clean.

Existing `bash`-dialect projects that keep `#!/bin/sh` scripts will see new reports from `sh/recommended`; set `languageOptions: { dialect: 'posix' }` for those files. The `require-strict-mode` docs now link to this rule from their `pipefail` note.
