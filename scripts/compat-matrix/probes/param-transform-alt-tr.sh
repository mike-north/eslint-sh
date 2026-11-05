# feature: compat/no-parameter-transformation advice
# checks: the `tr` examples the `@U`, `@u` and `@L` messages print when the minimum supported Bash is older than 4.0, written exactly as printed
# expect: HELLO Hello hello
v=hello
a=$(printf '%s' "$v" | tr '[:lower:]' '[:upper:]')
b=$(printf '%s' "${v%"${v#?}"}" | tr '[:lower:]' '[:upper:]')"${v#?}"
v=HELLO
c=$(printf '%s' "$v" | tr '[:upper:]' '[:lower:]')
printf '%s %s %s\n' "$a" "$b" "$c"
