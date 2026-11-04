# feature: compat/no-double-bracket advice
# checks: the message's `[ … ]` for tests and `case` for pattern matching
# expect: test case
if [ abc = abc ]; then a=test; else a=no; fi
case abc in a*) b=case ;; *) b=no ;; esac
printf '%s %s\n' "$a" "$b"
