# feature: unicodeEscape
# checks: `$'\u0041'`, `$'\u2713'` and `$'\U0001F389'`, outside U+0080–U+00FF, are decoded to UTF-8
# expect: 41e29c93f09f8e89
LC_ALL=C.UTF-8
printf '%s' $'\u0041' $'\u2713' $'\U0001F389' | od -An -tx1 | tr -d ' \n'; echo
