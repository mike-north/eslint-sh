---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add the deployment-target presets `sh.configs['bash-3.2']` and `sh.configs['posix-portable']`, and a guide to running eslint-sh beside shellcheck (`docs/shellcheck.md`). `bash-3.2` sets `languageOptions: { dialect: 'bash', shellVersion: '3.2' }` and enables all seven `sh/compat/*` version gates at `error`. `posix-portable` sets `languageOptions: { dialect: 'posix' }` and enables the same gates, `sh/compat/shebang-matches-dialect`, and `sh/require-strict-mode` configured as `set -eu` (not `pipefail`, which older `dash` and BusyBox `ash` reject), all at `error`. Unlike `recommended` and `agent-authored`, these two presets carry `languageOptions`, because the target they name is their meaning; a `languageOptions` of your own in the same entry overrides them. Compose them after `recommended`: `extends: [sh.configs.recommended, sh.configs['bash-3.2']]`. The umbrella package re-exports both unchanged.
