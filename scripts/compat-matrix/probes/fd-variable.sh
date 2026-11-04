# feature: fdVariable
# checks: `exec {fd}>file` allocates a descriptor into a variable
# expect: hi
exec {fd}>out
echo hi >&"$fd"
exec {fd}>&-
cat out
