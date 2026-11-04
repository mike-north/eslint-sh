# feature: mapfile
# checks: `mapfile -t a < file`, including a last line with no newline
# expect: 3:a|b c|d|
printf 'a\nb c\nd' > in.txt
mapfile -t a < in.txt
printf '%s:' "${#a[@]}"
printf '%s|' "${a[@]}"
printf '\n'
