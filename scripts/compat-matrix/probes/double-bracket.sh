# feature: doubleBracket
# checks: `[[ abc == a* ]]` matches a pattern, and an `if` on it takes its `then` branch
# expect: then
if [[ abc == a* ]]; then printf 'then\n'; else printf 'else\n'; fi
