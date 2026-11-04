# feature: caseFallthrough
# checks: `;&` runs the next branch without testing its pattern
# expect: ab
x=a
r=
case $x in a) r=a ;& b) r=${r}b ;; c) r=${r}c ;; esac
printf '%s\n' "$r"
