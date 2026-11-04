# feature: compat/no-case-modification advice
# checks: the four `tr` examples the message prints, written exactly as it prints them
# expect: Hello HELLO hELLO hello
u=hello
l=HELLO
a=$(printf '%s' "${u%"${u#?}"}" | tr '[:lower:]' '[:upper:]')"${u#?}"
b=$(printf '%s' "$u" | tr '[:lower:]' '[:upper:]')
c=$(printf '%s' "${l%"${l#?}"}" | tr '[:upper:]' '[:lower:]')"${l#?}"
d=$(printf '%s' "$l" | tr '[:upper:]' '[:lower:]')
printf '%s %s %s %s\n' "$a" "$b" "$c" "$d"
