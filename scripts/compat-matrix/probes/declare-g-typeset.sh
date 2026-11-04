# feature: declareGlobal
# checks: `typeset -g` inside a function sets a global
# expect: 1
f() { typeset -g x=1; }
f
printf '%s\n' "${x-unset}"
