# feature: appendAllRedirect
# checks: `&>>` appends stdout and stderr
# expect: one|two|
{ echo one; } &>> log
{ echo two >&2; } &>> log
tr '\n' '|' < log; echo
