# feature: nameref
# checks: `local -n` makes a nameref that assigns the caller's variable
# expect: set-by-ref
f() { local -n ref=$1; ref=set-by-ref; }
f target
printf '%s\n' "$target"
