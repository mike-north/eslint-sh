# Independent analysis integration work record

Base: eslint-sh c1cb0ebc673029085715d15aa6c151c147fe32ee.
Worktree: /Users/mnorth/.codex/worktrees/use-sh-analysis/eslint-sh.
Scope: consume syntax from sh-ast and observations from sh-analysis, remove
forwarding syntax subpaths, and retain ESLint view/UTF-16 adapters and lint policy.

## Current artifact identities

The complete hashes and provenance are in prospective-composition.json. The
core artifact comes from source 15797e7f2193d5628d81c2fee0da27913195b0e6,
with selected Go fork bbc7c4ace575d5de375726fdaa2a5c001c46564c and canonical
WASM 50f0e4434fba8255bf60f74cfe5f6f550defb75352e31523102c01aca54001c7.
Only its isolated package manifest is rewritten from 0.10.0 to prospective 0.11.0.
Core main 279d062723f793a8ff466bbd32bc18306a59f320 was read back from the
remote; root independently verified that its entire tree equals the artifact source.

Analysis source b74d3b24942daa8f1055354e5bba15d5ce4eb700 is an ordinary
source version 0.1.0 pack with no metadata rewrite. Its reviewed PR head is
dfeaf1369c194733d5a0811f311efb22c6fd3e23; the later commit adds evidence only.
Every packaged member of both tarballs was independently compared with the
producer receipt before installation. Installed code and declarations are
checked again from actual consuming modules. All earlier packages are historical
candidates and do not establish final package identity by a shared WASM hash.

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

## Validation and release boundary

Full Node 22 build, check and test gates pass against the final core and analysis
packages, with caches disabled and Nx/Vitest capped at 2. Node 24 receives focused
installed plugin/umbrella CJS/ESM, strict declarations, wrapper and resource checks.
Cold probes use Node's real ESM resolver with the actual parent URL; a nested
package test guards against cwd/hoisting assumptions. No WASM instance exists
through module imports. The first real lint creates one and its inventory helper
finishes before a queued microtask. Syntax-copy printing and independent output
reparsing establish stable fixes with unchanged original views.

Process-local pnpm_config_verify_deps_before_run=false retains verified installed
artifacts after temporary installation overrides are removed. The committed
manifest ranges, workspace configuration and lockfile contain no local paths or
invented registry integrity. Actual releases, ordinary lock refresh and hosted
exact-head CI remain separate acceptance gates. The user approved independent
Codex review for this correction batch; the provider monthly cap prevents further
provider requests. No merge or publication is performed by this integration task.
