# feature: compat/no-let advice
# checks: the message's arithmetic expansion, `n=$((1 + 2))`
# expect: 3
n=$((1 + 2))
printf '%s\n' "${n-unset}"
