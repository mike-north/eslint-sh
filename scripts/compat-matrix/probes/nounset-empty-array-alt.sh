# feature: compat/no-nounset-empty-array advice
# checks: the message's and suggestion's `${a[@]+"${a[@]}"}` under `set -u`, empty and with words that hold spaces
# expect: 0 2 [a b][c]
set -u
a=()
n=0
for x in ${a[@]+"${a[@]}"}; do n=$((n + 1)); done
b=('a b' c)
m=0
s=
for x in ${b[@]+"${b[@]}"}; do m=$((m + 1)); s="$s[$x]"; done
echo "$n $m $s"
