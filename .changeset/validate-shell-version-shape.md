---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

`languageOptions.shellVersion` is now validated to a `MAJOR[.MINOR]` numeric shape. Previously any
string — including `''` and `'not-a-version'` — was silently accepted; invalid values now throw a
`TypeError` naming the option, the received value, and the accepted shape, matching the existing
`dialect` validator's style. This is a behavior change for configs that were relying on invalid
`shellVersion` values being silently ignored, so it ships as a minor release per this project's 0.x
semver policy (breaking changes ship as minor, never major, before 1.0).
