# feature: nounsetEmptyArray
# checks: `"${a[*]}"` and unquoted `${a[@]}` of an empty array under `set -u`
# expect: ok
set -u
a=()
x="${a[*]}"
for y in ${a[@]}; do :; done
echo ok
