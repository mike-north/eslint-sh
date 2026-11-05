# feature: compat/no-source advice
# checks: the message's `. ./lib.sh`, the `.` special built-in with a path that contains a slash
# expect: loaded
printf 'v=loaded\n' > lib.sh
. ./lib.sh
printf '%s\n' "${v-unset}"
