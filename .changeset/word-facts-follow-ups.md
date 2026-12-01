---
'@eslint-sh/eslint-plugin': minor
---

Fix rule verdicts and suggestions found after the word-facts upgrade. `compat/no-mapfile` no longer suggests the read loop when the file may give `REPLY` attributes, which could make the loop run forever. `no-unchecked-cd` no longer suggests `|| exit` when a Zsh file defines `TRAPZERR`. `require-tty-guard` reports Zsh `read -q` even when stdin is redirected. `compat/no-test-v` no longer reports `-v` in a `test` that Bash rejects as a syntax error, such as `test -v name trailing`. `compat/no-printf-time-format` reads the format after an expanded attached destination such as `"-v$name"`, and both it and `compat/no-wait-n` stay quiet when Bash rejects an array destination such as `a[1][2]` (nested subscripts such as `a[b[0]]` are still accepted). `require-tty-guard` also no longer treats a Zsh `read -u p` as reading the coprocess once a later `-u` selects another descriptor.
