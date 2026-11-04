# feature: caseAttributes
# checks: `local -l` and `typeset -u`
# expect: hello HELLO
f() { local -l lo=HeLLo; typeset -u up=HeLLo; printf '%s %s\n' "$lo" "$up"; }
f
