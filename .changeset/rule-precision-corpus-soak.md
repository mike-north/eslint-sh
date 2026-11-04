---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Rule precision from the real-world corpus soak. Findings change on unchanged input:

- `sh/no-unchecked-cd` no longer reports a bare `cd`, `pushd` or `popd` written directly in the body of a `@test`, `setup`, `teardown`, `setup_file` or `teardown_file` under `dialect: "bats"` (or directly in a `( … )` subshell there), because bats runs those bodies with `errexit`. It is reported again after a `set +e` in the same body, until a `set -e`. Other functions and other dialects are unchanged.
- `sh/require-network-wrapper` no longer reports `curl --version`/`-V`, `curl --help`/`-h`, `curl --help all`, `wget --version`/`-V`, `wget --help`/`-h`, or `git clone` from a literal local source (`./x`, `../x`, `/x`, `file://…`; a `--recurse-submodules` or `--bundle-uri` clone still reports), and no longer reports a call to a function the file defines. `createWrapperRule` takes a new `localInvocations` option for these local-only forms.
- `sh/compat/no-declare-g` has a new message for options a plain assignment cannot express (`declare -Ag`, `declare -g -A`), which no longer suggests `name=value`.
- A parser runtime failure is reported as `eslint-sh parser runtime failure (not a syntax error in this file)` instead of a bare error message; syntax errors are unchanged.

Docs: `sh/max-script-complexity` states that statements inside `$(…)` are counted, the three Bash forms the parser rejects are listed with workarounds, and the compat docs show the disable-comment idiom for version-guarded code.
