# feature: epochVariables
# checks: `$EPOCHREALTIME` is set to seconds with a fraction
# expect: number
case "${EPOCHREALTIME:-}" in '' | *[!0-9.,]*) echo missing ;; *) echo number ;; esac
