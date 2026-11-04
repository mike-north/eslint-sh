# feature: compat/no-globstar advice
# checks: the message's `find a -name 'f.txt'` recursive search
# expect: a/b/c/f.txt
mkdir -p a/b/c && : > a/b/c/f.txt
find a -name 'f.txt'
