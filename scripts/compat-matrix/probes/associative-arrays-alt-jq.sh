# feature: compat/no-associative-arrays advice
# checks: the message's `jq -r --arg k "$key" '.[$k]' map.json` lookup (needs `jq` on PATH)
# expect: v
printf '{"k":"v","j":"w"}\n' > map.json
key=k
jq -r --arg k "$key" '.[$k]' map.json
