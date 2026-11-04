# feature: compat/no-parameter-transformation advice
# checks: the `@A` message's `declare -p`, whose output re-creates the variable
# expect: a b
v='a b'
s=$(declare -p v)
unset v
eval "$s"
printf '%s\n' "$v"
