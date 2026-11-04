# feature: caseModification
# checks: `${v^}`, `${v^^}`, `${v,}`, `${v,,}`
# expect: Hello HELLO hELLO hello
u=hello
l=HELLO
printf '%s %s %s %s\n' "${u^}" "${u^^}" "${l,}" "${l,,}"
