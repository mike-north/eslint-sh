# Independent analysis integration work record

Base: eslint-sh c1cb0ebc673029085715d15aa6c151c147fe32ee, later merged with main.
Scope: consume syntax from sh-ast and observations from sh-analysis, remove
forwarding syntax subpaths, and retain ESLint view/UTF-16 adapters and lint policy.

## Package identities

The plugin consumes the published `sh-ast@0.11.0` and `sh-analysis@0.1.0`. Their
registry integrity values are recorded in `validation/published-packages.json` and resolved by
pnpm-lock.yaml. The published sh-ast tarball packages the same WASM
(sha256 50f0e443...01c7) that earlier local candidates were validated against.
sh-analysis requires Node 22.14 or later, so the supported Node range and the CI
Node pin moved from 22.13 to 22.14.

## Outcomes and ownership

Tests preceded consumer implementation for removal of old exports, mapped
inventory identity/context/locations, opaque-code policy, wrapper grammar and
installed cold parse/helper/print behavior. Baseline failures showed forwarding
exports, absent getCommandInventory, and missing opaque diagnostics.

Opaque executable code reports even inside allowed dispatcher functions, matching
the embedded-code contract. Ordinary computed argv exemptions remain. Known-command
policies inspect represented sites. The dependency harvest carries uncertainties;
its only runtime callers are declaration rules, with no CLI/JSON serializer.
Unused-declaration deletion declines whenever inventory uncertainty exists.
Multibyte/CRLF spans are hand-counted and original node identities are retained.
No second grammar or fabricated nested commands are introduced for raw Zsh patterns.

The real-Linter resource regression failed against the historical binding because
inventory returned instead of refusing deep brace output. With the corrected
binding, SH_AST_INTERNAL propagates, parsed syntax stays unchanged, repeated
helper calls expose no partial cache, and ordinary linting reuses the parser after
each refusal. No consumer runtime fix is needed. Analysis-owned SH_ANALYSIS_RESOURCE
preserves its operation and exact RangeError cause through both word and inventory
helpers. A producer-created error is injected at the dependency boundary to verify
this preservation. The analysis package owns the actual deep-copy fixture; it is
not forced through ESLint's smaller parser budget.

The final analysis package rejects malformed wrapper tables and model entries
with its existing typed configuration error. Consumer cases were written first:
five malformed-input outcomes failed against the prior package while valid
controls passed. With the corrected package, malformed cases surface the intended
analysis error through both SourceCode and command-site helpers. Omitted/undefined
defaults, explicit empty and frozen tables, and repeated aliases keep their meaning.
No ESLint policy or public compatibility alias is added for this correction.

## Validation

Cold parsing stays synchronous through the whole ESLint call path: no WASM instance
exists through module imports, and the first real lint creates one whose inventory
helper finishes before a queued microtask. Syntax-copy printing and independent
output reparsing establish stable fixes with unchanged original views. No merge or
publication is performed by this integration task.
