# feature: negativeArrayIndex
# checks: reading `${a[-1]}` and `${a[-2]}`
# expect: z y
a=(x y z)
printf '%s %s\n' "${a[-1]}" "${a[-2]}"
