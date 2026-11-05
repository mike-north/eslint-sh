---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Declare project wrapper facts once with `settings: { sh: { transparentWrappers: ['with-retry'] } }`.
Every wrapper-following rule and `createWrapperRule` now reads this shared list of names or
JSON-expressible wrapper specs, together with the shared network wrapper. Explicit specs for
default wrapper names take effect, and path-invoked utility wrappers are followed consistently.
Conflicting network options/settings and contradictory shared wrapper specs fail clearly.

Remove the per-rule `transparentWrappers` options from `no-undeclared-commands` and
`no-unused-declarations`, and `allowWrappers` from `no-dynamic-invocation`; ESLint now rejects
these removed options. Move their lists to the shared nested setting with no per-rule override.
`allowWrappers` made its rule stricter by exposing dynamic wrapped commands; moving its list
preserves those checks and extends wrapper visibility to the other rules. Use `allowInFunctions`
or a justified ESLint disable comment if an actual allowance was intended.

Configured project wrappers can expose new eval, unchecked-directory-change, dynamic-invocation,
network-policy, and compatibility findings on unchanged scripts. They can also make an allowed
secret sink recognizable and suppress unsafe unused-declaration fixes when usage is incomplete.

Wrapper overrides also remove the lower-priority name's path semantics while retaining unrelated
aliases. Omitted and empty flag lists are equivalent. Shared specs compare option shapes only for
overlapping names; extra transparent aliases do not become approved network wrappers. Relative
utility wrapper paths are followed consistently even without shared settings or in rule-pack tables.

Explicit path specs take precedence over basename fallbacks in either configuration order.
Unused-declaration completeness also honors the resolved wrapper table instead of restoring
an overridden default's path semantics.
