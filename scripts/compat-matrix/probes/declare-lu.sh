# feature: caseAttributes
# checks: `declare -l` / `declare -u` case-converting attributes
# expect: hello HELLO
declare -l lo=HeLLo
declare -u up=HeLLo
printf '%s %s\n' "$lo" "$up"
