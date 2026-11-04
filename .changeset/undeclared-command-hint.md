---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

`sh/no-undeclared-commands` now tells you how to declare the command. With `commentPragma` bound, the report reads `'curl' is used but not declared. Add `# uses: curl` on a line below the shebang.` In a file with no shebang, it says `as the first line of the file` instead. Following the message literally clears the finding.

The text comes from a new optional `DeclarationConvention.declarationHint(command, sourceCode, file)` hook, which returns one sentence, or `null` for a name the convention can't express. A convention without the hook gets the shorter generic `Declare it with the project's declaration convention.` The old trailing clause, `so the script's dependencies are stated up front`, is gone. Update any test or tool that matches the old message text.
