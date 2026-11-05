# feature: compat/no-brace-sequence-padding-step advice
# checks: the messages' counting loops, the padded one with `printf '%02d\n'` and the stepped one by `i + 4`, each written exactly as printed
# expect: 01 02 03 1 5 9
padded=$(i=1; while [ "$i" -le 3 ]; do printf '%02d\n' "$i"; i=$((i + 1)); done)
stepped=$(i=1; while [ "$i" -le 9 ]; do echo "$i"; i=$((i + 4)); done)
echo $padded $stepped
