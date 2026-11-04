# feature: caseFallthrough
# checks: `;;&` goes on to test the next patterns
# expect: ac
x=a
r=
case $x in a) r=a ;;& b) r=${r}b ;; a) r=${r}c ;; esac
printf '%s\n' "$r"
