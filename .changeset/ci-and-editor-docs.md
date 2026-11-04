---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Document continuous integration and editor setup. The `eslint-sh` README gains a "Continuous integration" section with a complete GitHub Actions job, the `eslint` exit codes, how `--max-warnings 0` makes warnings fail, and a pre-commit hook that covers extensionless scripts. A new "Editor setup" section gives the VS Code ESLint extension settings from its documentation and lists exactly what still needs checking by hand in an editor. The command in the shellcheck guide now lints extensionless scripts too.
