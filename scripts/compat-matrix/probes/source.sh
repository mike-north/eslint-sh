# feature: sourceCommand
# checks: `source ./lib.sh` reads the file into the current shell
# expect: loaded
printf 'v=loaded\n' > lib.sh
source ./lib.sh
printf '%s\n' "${v-unset}"
