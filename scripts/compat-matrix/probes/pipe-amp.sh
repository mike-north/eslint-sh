# feature: pipeAll
# checks: `|&` pipes stderr too
# expect: err
{ echo err >&2; } |& cat
