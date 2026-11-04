# feature: mapfile
# checks: the `readarray -t a < file` synonym
# expect: 3:a|b c|d|
printf 'a\nb c\nd' > in.txt
readarray -t a < in.txt
printf '%s:' "${#a[@]}"
printf '%s|' "${a[@]}"
printf '\n'
