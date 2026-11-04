# feature: compat/no-case-fallthrough advice
# checks: the message's rewrites: the next branch's commands repeated for `;&`, and a second `case` for `;;&`
# expect: ab ac
x=a
r1=
case $x in a) r1=a; r1=${r1}b ;; b) r1=${r1}b ;; c) r1=${r1}c ;; esac
r2=
case $x in a) r2=a ;; esac
case $x in b) r2=${r2}b ;; a) r2=${r2}c ;; esac
printf '%s %s\n' "$r1" "$r2"
