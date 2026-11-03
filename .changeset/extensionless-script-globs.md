---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Document how to lint extensionless shell scripts such as `bin/deploy`. ESLint never lints a file that only a `files` pattern ending in `*` or `/**` matches, so `bin/*` and `bin/**` skip these scripts without a warning. The quickstart and the custom-rule tutorial now use `bin/?*`. A new Troubleshooting entry, "My extensionless scripts aren't being linted", lists patterns that work and shows how to check a file with `npx eslint --print-config bin/deploy`.
