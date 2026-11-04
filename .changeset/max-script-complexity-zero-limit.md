---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

`sh/max-script-complexity` now treats a limit of `0` as a real limit, matching ESLint's `max-depth`, `max-params` and `max-statements`: `maxFunctions: 0` forbids function declarations, `maxNesting: 0` forbids any nested construct and `maxStatements: 0` forbids any statement. A single limit is switched off by setting it to `null` (`{ maxFunctions: null }`); omitting a field still takes the default.

**Breaking for configs that used `0` to disable a limit:** `0` stays schema-valid, so no schema error will flag it, and those configs will start reporting. Replace `0` with `null` to keep the limit off. The built-in presets (`agent-authored` uses the defaults) are unaffected.
