# eslint-sh Rule Catalog

Status: draft v0.1 · 2026-07-15

Positioning, stated once and repeated in every rule doc: eslint-sh is a **convention and contract** linter — a *policy* layer, where shellcheck is the *gotcha* layer. shellcheck remains the general-correctness tool beside it, and **parity with shellcheck's diagnostic catalog is an explicit non-goal**: those ~100 checks are entangled with a decade of context heuristics, porting them would produce a permanently-incomplete second shellcheck, and the teams this project serves already run the real one. What shellcheck structurally cannot do — it has no plugin system, no custom rules, no notion of a project's conventions or deployment targets — is the entire reason this rule set exists. Every rule below is either a policy shellcheck treats as style, a constraint requiring project-specific configuration shellcheck can't express, or a portability target (bash 3.2, POSIX) shellcheck can't be pointed at. Where a rule deliberately overlaps shellcheck (`quote-expansions`, `no-eval`), its spec says why it exists anyway. Every rule declares `meta.languages: ["sh/sh"]`, ships `RuleTester` fixtures, a docs page, and — where marked — autofix (`fixable`) or suggestions.

Per-rule authoring requirements: every new rule, built-in or added later, declares exactly `meta.languages: ["sh/sh"]`. Not `"sh/*"`, and never omitted. This declaration is what makes ESLint ≥10.2 reject a config that applies the rule to a file whose language resolved to JavaScript, instead of reporting a misleading `Parsing error`. The repository enforces it mechanically, so a rule missing it cannot pass the gate. ARCHITECTURE.md, "Missing `language: 'sh/sh'`", records why the exact value is safe under plugin aliases, why the wildcard is rejected, and why no rule-level runtime check can stand in for it.

Config membership: R = `recommended`, A = `agent-authored` (superset of R plus contract rules at error severity), 3.2 = `bash-3.2`, P = `posix-portable`.

| Rule | Configs | Fix | One-liner |
|---|---|---|---|
| `require-strict-mode` | R, A | fix | `set -euo pipefail` (`set -eu` under `posix`; configurable) present near the top |
| `require-shebang` | R, A | fix | first line is a recognized shebang matching the configured dialect |
| `quote-expansions` | R, A | suggest | unquoted `$var`/`$(...)` in list contexts |
| `no-dynamic-invocation` | A | — | argv[0] must be statically enumerable |
| `no-eval` | R, A | — | `eval`, and `source` of non-literal paths |
| `no-undeclared-commands` | A* | — | used-but-undeclared external commands (pluggable convention) |
| `no-unused-declarations` | A* | fix | declared-but-unused dependencies (pluggable convention) |
| `no-secret-flags` | R, A | — | `--password=`/`--token=`-shaped literal arguments |
| `no-secret-env-reads` | A | — | reads of `*_TOKEN`/`*_SECRET`/etc. env vars outside allowed patterns |
| `require-tty-guard` | A | suggest | `read` from terminal without `[ -t 0 ]`-style guard |
| `require-network-wrapper` | A* | — | configured network commands must be wrapped by X |
| `no-unchecked-cd` | R, A | suggest | `cd` outside `&&`/<code>&#124;&#124;</code>/`if` context (subsumed by strict mode `-e`, kept for non-strict files) |
| `prefer-local` | A | fix | function-level variables declared `local` |
| `max-script-complexity` | A | — | caps on function count/nesting/statement count |
| `compat/shebang-matches-dialect` | R, A, P | — | shebang names a POSIX shell under `dialect: bash`, or bash under `dialect: posix` |
| `compat/*` (version packs) | 3.2, P | suggest | feature gates driven by `shellVersion`/`dialect` |

*\* inert until the consumer supplies configuration (convention or wrapper name); shipping defaults would smuggle project conventions into the generic layer.*

## Contract rules (the reason this project exists)

### `no-dynamic-invocation` — agent-authored, error

Reports any statement whose executed command cannot be statically enumerated: `"$cmd" args…`, `${tool} …`, `$(pick-tool) …`, and array-splat invocation `"${cmd[@]}"`. A script whose call graph can't be statically enumerated can't be mechanically vouched for — this is the load-bearing rule for review-and-sign workflows. Implementation: iterate `sourceCode.getCommandSites()` (so commands nested in `$(…)`, `<(…)`, pipelines and function bodies are checked once each) and resolve each site's effective command with `resolveInvokedCommand`, which follows transparent wrappers through `sh-ast/analyze`'s `resolveArgv0`. A non-static effective command reports: reason `embedded-command` (`bash -c "$x"`, `sh -c '…'`, `env -S '…'`) with message id `embeddedCommand`, every other reason with `dynamicInvocation`. `getCommandName` is not enough on its own: it does not follow wrappers, and the fixtures below need wrapper following. The wrappers followed are `DEFAULT_TRANSPARENT_WRAPPERS`, Bash's `builtin`, and shells invoked as commands (`bash`/`sh`/`dash`/`ksh`/`mksh`/`zsh`, with `-c` modeled as an unresolvable flag so it resolves as `embedded-command`, and `-s` as a chain stop). Options: `allowInFunctions: string[]` (escape hatch for dispatcher functions, each use still visible; suppresses `dynamicInvocation` only, inside a function of that name at any depth), `allowWrappers: string[]` (names **added to** the default transparent-wrapper list, mapped onto `resolveArgv0`'s `transparentWrappers` as name-only specs; e.g. `with-retry curl x` is clean while `with-retry "$c"` reports). Edge cases specified in fixtures: `exec "$@"` (report), `time ls` (transparent, ok), `sudo -u x "$prog"` (report — sudo is configured transparent, its target is dynamic), `echo "$("$cmd")"` (report the nested command), aliases don't exist in scripts (no handling). Analyzing `-c` strings and dataflow (`cmd=ls; "$cmd"`) are non-goals. No autofix or suggestion by design; the fix is a human decision.

### `no-undeclared-commands` / `no-unused-declarations` — pluggable convention

Consume the `DeclarationConvention` interface (PACKAGES.md). eslint-sh determines *usage* (via the harvest logic: every static command name, minus shell builtins and functions defined in-file, following configured transparent wrappers); the convention determines *declaration*. `no-unused-declarations` autofixes by deleting the stale declaration through a convention-provided edit hook, since only the convention knows its own syntax. The builtin list is dialect-aware (bash builtins vs POSIX special builtins) and versioned data, not hardcoded in rule logic. The two rules use different completeness policies on purpose: `no-undeclared-commands` reports wherever usage is known, but `no-unused-declarations` reports nothing in a file that may run code it cannot read (a dynamic command, an embedded command string, `eval`, a code-string `trap`, a sourced file, or a shell reading stdin), because over-reporting an undeclared command is safe and deleting a declaration is not.

### `require-network-wrapper` — configurable wrapper contract

Options: `{ commands: string[], wrapper: string, alsoTreatAsNetwork?: string[] }`. Default `commands`: `curl`, `wget`, `nc`, `ssh`, `scp`, `rsync`, `git` (fetch/clone/pull/push subcommands only — subcommand matching is part of the spec). Reports listed commands not appearing as an argument of the configured wrapper. A command or wrapper run by path matches by basename (`/usr/bin/curl` is `curl`), so a path cannot bypass the policy. The wrapper name has **no default**: a generic linter must not invent your policy. Toolsmith binds its own wrapper name in its pack; a CI team might bind `with-retry`. This rule is the template for "must be wrapped by X" rules generally; its implementation exposes a `createWrapperRule(options)` factory other packs can reuse.

## Hygiene rules

### `require-strict-mode` — fix

Reports files lacking the configured prologue within the first N (default 5) non-comment statements. Options: `mode: string | string[]`, `allowShebangOnly: boolean`. Autofix inserts after the shebang. The default prologue depends on the dialect: when `mode` is not configured, a file whose `languageOptions.dialect` is `posix` requires `set -eu` (`errexit`, `nounset`), and `bash`, `bats`, `mksh` and `zsh` require `set -euo pipefail`. `pipefail` was added to POSIX only in POSIX.1-2024, and older `dash` and BusyBox `ash` reject it, so a `pipefail` default would let the autofix break a working `#!/bin/sh` script; under `posix` it stays opt-in through `mode`. A configured `mode` always wins, whatever the dialect. The dialect is read from `languageOptions`, not the shebang (fixtures assert the combination). Why not shellcheck: shellcheck warns about *consequences* of missing `-e` case-by-case; this enforces the *policy*.

### `quote-expansions` — suggestion

Reports unquoted `ParamExp`/`CmdSubst` in word positions subject to splitting/globbing (command args, `for` lists, array elements — not `[[ ]]`, not RHS of assignment, not case words: the exemption list is the spec's hard part, enumerated with a fixture per exemption). Suggestion (not autofix) wraps in double quotes — suggestion because quoting can change intended splitting behavior. Overlaps SC2086 deliberately: teams adopting eslint-sh without shellcheck still need this one; docs say "disable here if you run shellcheck" and the `recommended` config keeps it at warn.

### `no-secret-flags` / `no-secret-env-reads`

Pattern-driven, both option-configurable with defaults: flag patterns `/^(?!.*-(?:stdin|file)$)--?(?:access-|auth-?)?(?:password|passwd|token|secret|api-?key|auth(?:key|orization)?)(?![a-z])/i` with a **literal** value (a `ParamExp` value is fine — that's the correct pattern); env-read patterns `/(_TOKEN|_SECRET|_PASSWORD|_KEY)$/` appearing outside an allow-list of sink commands. These are heuristic screens with documented false-positive expectations, warn severity in `recommended`, error in `agent-authored`. Message text always suggests the alternative (read from stdin, use a credential helper, pass via env to the child rather than argv — argv is world-visible in `ps`).

The flag pattern's shape is deliberate. The secret words are `password`, `passwd`, `token`, `secret`, `api-key`/`apikey`, `auth`, `authkey` (`tailscale up --authkey=…`), and `authorization`. A letter directly after the secret word stops the match, so `--author`, `--tokens`, and `--tokenizer` are clean; a digit does not, so `--password2`, `--token1`, and `--secret2` report. A name ending in `-stdin` or `-file` (`--password-stdin`, `--password-file`, `--token-file`, `--secret-file`, `--passwd-file`) is excluded: those flags take the secret from stdin or a file, which are the alternatives the message recommends, and the word after `--password-stdin` is a positional argument, not a value. An earlier start-anchored-only default (`/^--?(password|passwd|token|secret|api-?key|auth)/i`) reported all of these, which teaches users to disable the rule. `--auth-token` and `--access-token` keep reporting through an explicit `access-`/`auth` qualifier before the secret word; `--access-token` was not matched before. The qualifier list is closed on purpose: a general prefix would also match negations such as `--no-password`, which take no value, so `--my-token` stays clean and projects add their own names through the option. A further `-segment` after the secret word still matches (`--secret-key`, `--authorization-token`, `--token-type`), keeping real secret flags at the cost of some false positives. Compared with the earlier default, a name stops matching only in two cases. Either it ends in `-stdin` or `-file`, or a letter directly follows its secret word, where the secret word is read in full: `authkey` and `authorization` are whole words, and an `auth` qualifier is part of the word that follows it (`--authtoken`). Examples are `--author`, `--tokens`, `--passwordfile`, and `--authkeys`. The only name newly matched is one with the `access-` qualifier (`--access-token`).

### `require-tty-guard`

Reports `read` (and configurable interactive commands: `select`, anything with `-p`) not dominated by a `[ -t 0 ]`/`[[ -t 0 ]]` test or an explicit `< redirection`. "Dominated by" means: lexically inside an `IfClause`/`&&` chain whose condition contains the TTY test — a deliberately shallow, syntactic notion (no dataflow), specified as such so its limits are honest. Suggestion offers the guard skeleton. Rationale for agent-authored scripts: an unguarded interactive prompt is a hang in CI and an injection surface in automation.

## Version-compat packs (`compat/*`)

One rule namespace, many small rules, all reading `context.languageOptions.shellVersion` and `dialect`; each is a no-op when the option signals the feature is available. Verified fact motivating the whole pack: the parser accepts everything its *grammar* knows regardless of target version (bash mode parses `declare -A` and `mapfile` even for `shellVersion: "3.2"`; posix mode even parses `declare -A` as a plain command). Enforcement is entirely here.

The bash-3.2 pack (macOS stock bash), each rule with the portable alternative in its message: `compat/no-associative-arrays` (→ "consider pushing keyed-lookup logic into `jq`"), `compat/no-mapfile` (→ `while IFS= read -r` loop; suggestion provides it), `compat/no-case-modification` (`${var,,}`/`${var^^}` → `tr`), `compat/no-negative-array-index` (→ `${arr[$((${#arr[@]}-1))]}`), `compat/no-declare-g`, `compat/no-coproc`, `compat/no-lastpipe-semantics` (flag `shopt -s lastpipe`), plus a data-driven gate table (feature → minimum version) so new gates are table rows, not new rule logic.

The posix-portable pack gates bash-isms when `dialect: "posix"` scripts are edited under bash tooling or when a bash file claims `#!/bin/sh`: `compat/shebang-matches-dialect` is the keystone rule (a `#!/bin/sh` shebang with `dialect: bash` config, or bash syntax under a sh shebang, is reported at the shebang).

Gate semantics (issue #151; user-facing statement in `packages/eslint-plugin/docs/compat.md`): every compat rule is built with `createCompatRule` over one gate-table row `{ bash: minVersion | null, posix: boolean }` (`null` = every Bash has it). An unset `shellVersion` means the newest version, so no compat rule reports. Versions compare numerically by major then minor (`"4"` = `4.0`, `"3.10"` > `"3.2"`). `dialect: "posix"` makes Bash-only features unavailable at any `shellVersion`. `bats` is gated as Bash; `mksh` and `zsh` are not gated (their `shellVersion` numbers their own releases and the table has no data for them). Compat rules live under the `compat/` rule namespace (`sh/compat/no-mapfile`) with docs at `docs/rules/compat/<name>.md`; the catalog's `compat/*` row covers each compat rule that has no row of its own (`compat/shebang-matches-dialect` keeps its own row, and all three sources live in `src/rules/compat/`). `compat/no-associative-arrays` reads `declare`/`typeset` options only (not `local -A`, `readonly -A`, `export -A`). `compat/no-mapfile`'s suggestion rewrites exactly `mapfile -t [NAME]` written directly in a Bash-family file, to `{ NAME=(); while IFS= read -r || [ -n "$REPLY" ]; do NAME+=("$REPLY"); done; }`.

Spec discipline for every compat rule: the fixture set includes (a) the feature used under a version where it's illegal → report with alternative, (b) same feature under a version where it's legal → no report, (c) the suggested alternative itself → no report.

## Explicitly rejected for the generic layer

`require-contract-header`, `with-timeout` enforcement, vault/credential-manager integration: these are downstream conventions; the extension points above are their landing zone. Formatting rules: `ast-services`/shfmt territory. Re-implementations of shellcheck diagnostics beyond the two justified overlaps above.
