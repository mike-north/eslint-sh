# feature: compat/no-nameref advice
# checks: the message's `printf -v "$name" '%s' value` to assign and `${!name}` to read by name
# expect: set-by-ref v
f() { printf -v "$1" '%s' set-by-ref; }
f target
src=v
g() { printf '%s\n' "${!1}"; }
printf '%s %s\n' "$target" "$(g src)"
