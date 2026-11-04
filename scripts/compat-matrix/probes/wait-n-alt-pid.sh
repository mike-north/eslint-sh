# feature: compat/no-wait-n advice
# checks: the message's `wait "$pid"` on a job's saved `$!`, which returns that job's status
# expect: 3 0
(exit 3) &
first=$!
sleep 0 &
second=$!
wait "$first"; a=$?
wait "$second"; b=$?
printf '%s %s\n' "$a" "$b"
