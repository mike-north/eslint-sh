# feature: compat/no-test-v advice
# checks: the message's `[ -n "${name+set}" ]`, under `set -u`, for a set, an empty and an unset variable
# expect: set set unset
set -u
x=1; e=
if [ -n "${x+set}" ]; then a=set; else a=unset; fi
if [ -n "${e+set}" ]; then b=set; else b=unset; fi
if [ -n "${nope+set}" ]; then c=set; else c=unset; fi
printf '%s %s %s\n' "$a" "$b" "$c"
