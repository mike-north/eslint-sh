---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Documented the `languageOptions` schema (`dialect`, `shellVersion`, `directivePrefix`) in a
reference table in both READMEs, listing the allowed values, default, and effect of each option.
Added a plain-language note above the usage example clarifying that this release reports shell
syntax (parse) errors only, so a "0 problems" result means the script parsed, not that it is
free of problems. Replaced repo-relative design-doc links with public GitHub URLs so they resolve
for registry users who only have the published README, and removed internal milestone
terminology from the README prose.
