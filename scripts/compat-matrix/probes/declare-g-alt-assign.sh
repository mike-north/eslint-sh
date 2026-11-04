# feature: compat/no-declare-g advice
# checks: the message's plain `name=value` and `export name=value` inside a function
# expect: 1 2 2
f() { x=1; export y=2; }
f
printf '%s %s %s\n' "${x-unset}" "${y-unset}" "$(sh -c 'printf %s "${y-unset}"')"
