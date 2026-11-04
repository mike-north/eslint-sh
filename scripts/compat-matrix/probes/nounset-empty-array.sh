# feature: nounsetEmptyArray
# checks: `"${a[@]}"` of an empty array under `set -u`
# expect: ok
set -u
a=()
for x in "${a[@]}"; do :; done
echo ok
