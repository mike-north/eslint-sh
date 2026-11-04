# feature: compat/no-parameter-transformation advice
# checks: the `@Q` message's `printf '%q'`, whose output `eval` reads back as the same value
# expect: same
v="a b'c\$d"
q=$(printf '%q' "$v")
eval "w=$q"
[ "$w" = "$v" ] && echo same
