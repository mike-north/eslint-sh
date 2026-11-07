# feature: testVariableSet
# checks: `[[ -v name ]]` and `test -v name`
# expect: set unset set
x=1
if [[ -v x ]]; then a=set; else a=unset; fi
if [[ -v nope ]]; then b=set; else b=unset; fi
if test -v x; then c=set; else c=unset; fi
printf '%s %s %s\n' "$a" "$b" "$c"
