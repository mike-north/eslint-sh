# feature: associativeArrays
# checks: `typeset -A m` keeps two string keys apart
# expect: v w
typeset -A m
m[k]=v
m[j]=w
printf '%s %s\n' "${m[k]}" "${m[j]}"
