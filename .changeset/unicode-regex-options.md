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
escaped hyphen inside a character class does not need migration.

All regex syntax errors, including `(`, fail when the enabled rule first runs on
a file, naming the rule, option and pattern; the ESLint CLI exits with status 2.
`--print-config` will not catch any regex syntax errors. JSON-schema checks still
validate option shapes, but regex syntax is checked only by the shared compiler
with the actual flags. ESLint's flagless `regex` format is deliberately omitted:
it would reject valid Unicode sources such as `^[\u{41}-\u{5A}]+$`.
