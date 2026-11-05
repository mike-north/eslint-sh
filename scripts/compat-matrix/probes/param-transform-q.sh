# feature: parameterTransformation
# checks: `${v@Q}` quoting transformation
# expect: 'a b'
v='a b'
printf '%s\n' "${v@Q}"
