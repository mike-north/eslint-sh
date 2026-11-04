# feature: compat/no-epoch-variables advice
# checks: the message's `$(date +%s)` (GNU, BSD and BusyBox `date`, not POSIX) is a number
# expect: number
case "$(date +%s)" in '' | *[!0-9]*) echo missing ;; *) echo number ;; esac
