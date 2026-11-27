---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Recognize GNU env long-option abbreviations, nested static split strings, and environment assignments with empty or expanded names. Reject bare CRLF interpreter paths or names and escape the whitespace that the kernel retains in diagnostics.

Apply the existing strict-mode option reader to the kernel and GNU env arguments, including flags after an unquoted carriage return. Preserve the recognized prefix before an uncertain or unrecognized argument. Withhold startup-option credit when an argument contains whitespace or when GNU env changes the working directory or overrides argv0.

Merge equivalent nested split readings and superseded directory choices, share argument suffixes, and bound work by the original argument length with a floor that covers a 256-byte Linux shebang.

Known limitations. The shared parser can credit options when dash rejects `-euB` or Bash `-t` or BusyBox `sh -o nolog` skips the body. Valid startup switches outside the shared syntax can end option reading before later flags, as in Bash `-O extglob -eu`. The shared fixer can emit `set -b` for `notify`, which Zsh rejects.
