# feature: compat/no-pipe-all advice
# checks: the message's and suggestion's `2>&1 |`, also after a redirection of the left side, as `|&` orders it
# expect: err|out|late|
{ echo err >&2; } 2>&1 | tr '\n' '|'
{ echo out; echo late >&2; } 2> /dev/null 2>&1 | tr '\n' '|'
echo
