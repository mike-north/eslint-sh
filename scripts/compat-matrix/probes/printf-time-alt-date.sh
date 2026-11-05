# feature: compat/no-printf-time-format advice
# checks: the message's `date '+FORMAT'` for the current time, here `date '+%Y'`
# expect: year
case "$(date '+%Y')" in [0-9][0-9][0-9][0-9]) echo year ;; *) echo other ;; esac
