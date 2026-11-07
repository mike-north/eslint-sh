# feature: compat/no-fd-variable advice
# checks: the message's fixed descriptor number, `exec 3>file` … `exec 3>&-`
# expect: hi
exec 3>out
echo hi >&3
exec 3>&-
cat out
