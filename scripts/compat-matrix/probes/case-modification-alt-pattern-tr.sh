# feature: compat/no-case-modification advice
# checks: the pattern message's `tr a A` advice, spelling out the matched characters
# expect: heLLo
u=hello
printf '%s\n' "$(printf '%s' "$u" | tr l L)"
