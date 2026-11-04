# feature: compat/no-case-attributes advice
# checks: the message's `$(printf '%s' "$v" | tr '[:upper:]' '[:lower:]')` and its upper-case twin
# expect: hello HELLO
v=HeLLo
lo=$(printf '%s' "$v" | tr '[:upper:]' '[:lower:]')
up=$(printf '%s' "$v" | tr '[:lower:]' '[:upper:]')
printf '%s %s\n' "$lo" "$up"
