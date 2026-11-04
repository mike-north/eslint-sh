# feature: negativeArrayIndex
# checks: the element length `${#a[-1]}`
# expect: 3
a=(x y zzz)
printf '%s\n' "${#a[-1]}"
