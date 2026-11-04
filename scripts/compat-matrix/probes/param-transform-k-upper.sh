# feature: parameterTransformationQuotedKeys
# checks: `${a[@]@K}` quoted key-value pairs
# expect: 0 "x" 1 "y"
a=(x y)
printf '%s\n' "${a[*]@K}"
