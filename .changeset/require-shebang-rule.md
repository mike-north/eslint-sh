---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add the `sh/require-shebang` rule. It reports a file whose line 1 is not a shebang (`missingShebang`), and a shebang that does not run `bash`, `sh`, `dash`, `ksh`, `mksh`, `zsh` or `bats` by absolute path or through an absolute-path `env` such as `/usr/bin/env` (`unrecognizedInterpreter`). A UTF-8 byte order mark before `#!` is allowed. The rule does not compare the shebang with `languageOptions.dialect`.

The autofix inserts a missing shebang built from the configured dialect (`posix` becomes `sh`). The `style` option picks `#!/usr/bin/env <shell>` (`'env'`, the default) or `#!/bin/<shell>` (`'absolute'`). An unrecognized interpreter has no autofix. The rule is not in any preset config yet, so turn it on with `'sh/require-shebang': 'error'`.
