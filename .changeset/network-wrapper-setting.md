---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Declare your network wrapper once with the new shared setting `settings.sh.networkWrapper`, a name or a `WrapperSpec`. It turns on `sh/require-network-wrapper`, and `sh/no-undeclared-commands` and `sh/no-unused-declarations` read it as well. With it set, `curl` in `with-retry curl x` counts as used, and an undeclared `curl` there is reported.

Before this change, the wrapper had to be named in three places: the network rule's `wrapper` option, and `transparentWrappers` on both declaration rules. Configs that set only `wrapper` let an undeclared `curl` behind the wrapper pass silently.

The `wrapper` rule option still works, and takes precedence for the network rule. Only the setting reaches the declaration rules, though, so move the wrapper into settings. A malformed setting stops linting with an error that starts `Invalid settings.sh.networkWrapper:`.
