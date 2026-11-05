# feature: nameref
# checks: `declare -n` and `typeset -n` read through a nameref
# expect: v v
target=v
declare -n r1=target
typeset -n r2=target
printf '%s %s\n' "$r1" "$r2"
