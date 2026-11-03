---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add `configs.recommended`, a preset that supplies `plugins: { sh }` and `language: 'sh/sh'` so your config no longer needs a `language` key. It is a single config object with no `files` key, so it lints exactly the paths you match, including extensionless scripts:

```js
import { defineConfig } from 'eslint/config';
import sh from 'eslint-sh';

export default defineConfig({
  files: ['**/*.sh', 'bin/?*'],
  extends: [sh.configs.recommended],
});
```

The preset enables no rules yet. The `eslint-sh` umbrella exposes the same object.
