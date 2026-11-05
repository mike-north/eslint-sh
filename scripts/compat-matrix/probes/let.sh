# feature: letCommand
# checks: `let n=1+2` assigns the sum
# expect: 3
let n=1+2
printf '%s\n' "${n-unset}"
