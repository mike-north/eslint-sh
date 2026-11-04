# feature: declareGlobal
# checks: `declare -g` inside a function sets a global
# expect: 1
f() { declare -g x=1; }
f
printf '%s\n' "${x-unset}"
