# feature: compat/no-nounset-empty-array advice
# checks: the suggestion's `"${a[*]-}"` under `set -u` gives one empty word for an empty array, and the joined words otherwise
# expect: 1 [] [a b c]
set -u
a=()
n=0
for x in "${a[*]-}"; do n=$((n + 1)); done
b=('a b' c)
printf '%s [%s] [%s]\n' "$n" "${a[*]-}" "${b[*]-}"
