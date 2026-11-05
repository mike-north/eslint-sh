---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Compile every regex option with Unicode (`u`) semantics. `no-secret-flags` keeps
case-insensitive matching (`iu`), including capitals in custom patterns;
`no-secret-env-reads` and `prefer-local` remain case-sensitive. Unicode property
and code point escapes now work consistently. Each rule page documents and tests
its matching examples and links to the shared regex-option contract.

Migration: custom sources invalid under `u` now raise configuration errors naming
the rule, option and pattern. Examples include `\-` outside a character class,
`\q` (including `[\q]`) and incomplete quantifiers such as `a{,5}`. Remove an
unnecessary identity escape or escape literal braces. `[\-]` remains valid: an
escaped hyphen inside a character class does not need migration. JSON-schema
checks still validate option shapes; the shared compiler validates regex syntax
with the flags actually used, on the first file linted with the rule.
