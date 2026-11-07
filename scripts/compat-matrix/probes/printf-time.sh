# feature: printfTimeFormat
# checks: `printf '%(%Y)T' 0` builtin date formatting
# expect: 1970
TZ=UTC printf '%(%Y)T\n' 0
