---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Explain a shell config that reaches non-shell files. When `language: 'sh/sh'` applies to a file with a common non-shell extension (`.js`, `.mjs`, `.cjs`, `.jsx`, `.ts`, `.mts`, `.cts`, `.tsx`, `.json`, `.jsonc`, `.json5`, `.md`, `.css`, `.html`, `.vue`, `.svelte`, `.yml`, `.yaml`), the plugin no longer tries to parse it as shell. It reports one fatal message at line 1, column 1 that names the file type and shows the fix. The usual cause is `sh.configs.recommended` used on its own, without `files`:

```js
export default defineConfig([{ files: ['**/*.sh'], extends: [sh.configs.recommended] }]);
```

Shell extensions, extensionless files and any other extension are parsed as before.
