# feature: braceSequencePaddingStep
# checks: zero-padded `{01..03}` and stepped `{1..9..4}` brace expansion
# expect: 01 02 03 1 5 9
echo {01..03} {1..9..4}
