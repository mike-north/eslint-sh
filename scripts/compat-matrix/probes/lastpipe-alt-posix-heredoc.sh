# feature: compat/no-lastpipe-semantics advice (POSIX)
# checks: the POSIX message's here-document feeding the loop
# expect: 2
n=0
while read -r line; do n=$((n + 1)); done << END
$(printf 'a\nb\n')
END
printf '%s\n' "$n"
