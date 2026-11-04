# feature: waitNext
# checks: `wait -n` waits for the next job to finish
# expect: 3
(exit 3) &
sleep 2 &
wait -n
printf '%s\n' "$?"
