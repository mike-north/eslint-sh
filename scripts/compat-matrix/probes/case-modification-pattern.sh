# feature: caseModification
# checks: the pattern forms `${v^^l}` and `${v,,L}`
# expect: heLLo HEllO
u=hello
l=HELLO
printf '%s %s\n' "${u^^l}" "${l,,L}"
