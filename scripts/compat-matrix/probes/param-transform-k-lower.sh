# feature: parameterTransformationKeys
# checks: `${a[@]@k}` key-value pairs as separate words
# expect: 0|x|1|y|
a=(x y)
printf '%s|' "${a[@]@k}"; echo
