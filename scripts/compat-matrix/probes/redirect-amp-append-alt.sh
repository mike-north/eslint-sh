# feature: compat/no-append-all-redirect advice
# checks: the message's and suggestion's `>> log 2>&1` appends stdout and stderr
# expect: one|two|
{ echo one; } >> log 2>&1
{ echo two >&2; } >> log 2>&1
tr '\n' '|' < log; echo
