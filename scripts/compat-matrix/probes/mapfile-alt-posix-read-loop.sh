# feature: compat/no-mapfile advice (POSIX)
# checks: the message's `while IFS= read -r` loop, with a named variable as POSIX requires
# expect: a|b c|d|
printf 'a\nb c\nd' > in.txt
while IFS= read -r line || [ -n "$line" ]; do printf '%s|' "$line"; done < in.txt
printf '\n'
