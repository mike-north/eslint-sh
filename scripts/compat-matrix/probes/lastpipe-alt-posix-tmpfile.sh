# feature: compat/no-lastpipe-semantics advice (POSIX)
# checks: the POSIX message's `cmd > "$tmp"` then `while read -r line; do …; done < "$tmp"`
# expect: 2
tmp=$(mktemp)
printf 'a\nb\n' > "$tmp"
n=0
while read -r line; do n=$((n + 1)); done < "$tmp"
rm -f "$tmp"
printf '%s\n' "$n"
