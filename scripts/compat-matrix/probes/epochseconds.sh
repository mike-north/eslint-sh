# feature: epochVariables
# checks: `$EPOCHSECONDS` is set to a number
# expect: number
case "${EPOCHSECONDS:-}" in '' | *[!0-9]*) echo missing ;; *) echo number ;; esac
