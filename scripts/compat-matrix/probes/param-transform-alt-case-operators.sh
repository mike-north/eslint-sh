# feature: compat/no-parameter-transformation advice
# checks: the case messages' Bash 4.0 spellings when the minimum supported Bash is from 4.0 to 5.0: `"${v^^}"`, `"${v^}"`, `"${V,,}"`
# expect: HELLO Hello hello
v=hello; V=HELLO
printf '%s %s %s\n' "${v^^}" "${v^}" "${V,,}"
