# feature: compat/no-unicode-escape advice
# checks: the message's UTF-8 bytes as octal escapes, `$'\303\251'`, with no locale set
# expect: c3a9
printf '%s' $'\303\251' | od -An -tx1 | tr -d ' \n'; echo
