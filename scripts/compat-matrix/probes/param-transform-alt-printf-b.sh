# feature: compat/no-parameter-transformation advice
# checks: the `@E` message's `printf '%b'` expanding backslash escapes
# expect: x|y
e='x\ty'
printf '%b\n' "$e" | tr '\t' '|'
