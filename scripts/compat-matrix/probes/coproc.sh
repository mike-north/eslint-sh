# feature: coproc
# checks: `coproc cat`, writing to and reading back from `${COPROC[@]}`
# expect: hi
coproc cat
echo hi >&"${COPROC[1]}"
read -r line <&"${COPROC[0]}"
printf '%s\n' "$line"
