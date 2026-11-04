# feature: compat/no-negative-array-index advice
# checks: the message's `${arr[$((${#arr[@]}-1))]}`, the suggestion's `-2` form, and the docs' assignment form
# expect: z y x y Z
arr=(x y z)
printf '%s %s ' "${arr[$((${#arr[@]}-1))]}" "${arr[$((${#arr[@]}-2))]}"
arr[$((${#arr[@]}-1))]=Z
printf '%s\n' "${arr[*]}"
