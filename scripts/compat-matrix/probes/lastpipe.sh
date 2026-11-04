# feature: lastpipe
# checks: `shopt -s lastpipe` runs the last pipeline element in the current shell
# expect: 2
shopt -s lastpipe
n=0
printf 'a\nb\n' | while read -r line; do n=$((n + 1)); done
printf '%s\n' "$n"
