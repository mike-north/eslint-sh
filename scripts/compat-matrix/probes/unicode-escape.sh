# feature: unicodeEscapeLatin1
# checks: `$'\u00e9'` (U+00E9, inside U+0080–U+00FF) is decoded to UTF-8 e-acute
# expect: c3a9
LC_ALL=C.UTF-8
printf '%s' $'\u00e9' | od -An -tx1 | tr -d ' \n'; echo
