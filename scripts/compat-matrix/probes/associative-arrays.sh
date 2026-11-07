# feature: associativeArrays
# checks: `declare -A m` keeps two string keys apart
# expect: v w
declare -A m
m[k]=v
m[j]=w
printf '%s %s\n' "${m[k]}" "${m[j]}"
