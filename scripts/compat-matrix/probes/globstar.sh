# feature: globstar
# checks: `shopt -s globstar` makes `**` recurse
# expect: a/b/c/f.txt
mkdir -p a/b/c && : > a/b/c/f.txt
shopt -s globstar
printf '%s\n' a/**/f.txt
