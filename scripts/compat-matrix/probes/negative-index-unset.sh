# feature: negativeArrayIndex
# checks: `unset 'a[-1]'`
# expect: 2 x y
a=(x y z)
unset 'a[-1]'
printf '%s %s\n' "${#a[@]}" "${a[*]}"
