# feature: parameterTransformation
# checks: the other Bash 4.4 operators `${v@E}`, `${v@P}`, `${v@A}`, `${v@a}`
# expect: x|y lit v='a b' i
e='x\ty'; p=lit; v='a b'; declare -i n=1
printf '%s %s %s %s\n' "${e@E}" "${p@P}" "${v@A}" "${n@a}" | tr '\t' '|'
