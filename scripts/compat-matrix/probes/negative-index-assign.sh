# feature: negativeArrayIndex
# checks: assigning `a[-1]=Z`
# expect: x y Z
a=(x y z)
a[-1]=Z
printf '%s\n' "${a[*]}"
