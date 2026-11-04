# feature: compat/no-mapfile advice
# checks: the suggestion's exact rewrite of `mapfile -t a < in.txt`, from a pipeline too
# expect: 3:a|b c|d| 3:a|b c|d|
printf 'a\nb c\nd' > in.txt
{ a=(); while IFS= read -r || [ -n "$REPLY" ]; do a+=("$REPLY"); done; } < in.txt
printf '%s:' "${#a[@]}"
printf '%s|' "${a[@]}"
printf ' '
cat in.txt | { a=(); while IFS= read -r || [ -n "$REPLY" ]; do a+=("$REPLY"); done; printf '%s:' "${#a[@]}"; printf '%s|' "${a[@]}"; }
printf '\n'
