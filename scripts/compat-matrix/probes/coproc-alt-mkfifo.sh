# feature: compat/no-coproc advice
# checks: the message's named-pipe pattern: `mkfifo`, a background reader/writer, the script opening both pipes
# expect: hi
mkfifo to_co from_co
cat < to_co > from_co &
exec 3> to_co 4< from_co
echo hi >&3
exec 3>&-
read -r line <&4
exec 4<&-
wait
printf '%s\n' "$line"
