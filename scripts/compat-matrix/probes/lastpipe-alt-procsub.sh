# feature: compat/no-lastpipe-semantics advice
# checks: the message's `while read -r line; do …; done < <(cmd)`
# expect: 2
n=0
while read -r line; do n=$((n + 1)); done < <(printf 'a\nb\n')
printf '%s\n' "$n"
