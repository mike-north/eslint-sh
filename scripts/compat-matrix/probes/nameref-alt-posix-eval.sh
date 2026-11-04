# feature: compat/no-nameref advice (POSIX)
# checks: the POSIX message's `eval "$name=\$value"` to assign and `eval "value=\$$name"` to read by name
# expect: set-by-ref v
f() { name=$1; value=set-by-ref; eval "$name=\$value"; }
f target
src=v
name=src
eval "value=\$$name"
printf '%s %s\n' "$target" "$value"
