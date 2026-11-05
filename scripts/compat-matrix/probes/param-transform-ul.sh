# feature: parameterTransformationCase
# checks: `${v@U}` / `${v@L}` / `${v@u}` case transformations
# expect: HELLO hello Hello
v=hello; V=HELLO
printf '%s %s %s\n' "${v@U}" "${V@L}" "${v@u}"
