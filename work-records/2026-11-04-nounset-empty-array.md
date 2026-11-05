# Nounset empty-array local proofs

All **42** baseline reports in the selected 16-project soak corpus were classified by reading their assignments, guards, callers, and relevant helpers. This is the whole population, rather than a sample of 50. No CRLF duplicates or synthetic reports were added. Corpus scripts were read as data and never executed.

The rule was measured through the built plugin and ESLint 10.7.0's `Linter`, with only `sh/compat/no-nounset-empty-array` enabled and `dialect: 'bash', shellVersion: '3.2'`. Selection matches the soak's tracked shell-file, interpreter, size and binary filters. All 2,867 selected files were stress-tested under that target; all 42 findings belong to Bash-scope files. Both rules saw the same bytes in the paired comparison, recorded with per-file SHA-256 hashes. Parser diagnostics were identical (598, including expected rejection of bats inputs under the Bash target).

| Classification                                          | Before | After | Removed |
| ------------------------------------------------------- | -----: | ----: | ------: |
| Real risk                                               |      7 |     7 |       0 |
| Unreachable empty-array abort under inspected contracts |     35 |    33 |       2 |
| Total reports                                           |     42 |    40 |       2 |

“Real risk” means the inspected code permits a possibly empty input path; it is not a claim that a corpus script was executed or a production incident reproduced. “Unreachable” means the inspected program contract excludes this particular empty-array/nounset abort, sometimes using caller/helper invariants the rule deliberately does not infer.

The two suppressed reports are pyenv-global's and pyenv-version's positive length guards. The other 33 excluded aborts remain reported because their proof crosses calls, dynamic shell behavior, declarations or wider control flow. These narrow proofs remove only 2 of 35 noisy reports. **Proposed follow-up: remove this rule from the `bash-3.2` preset and make it an explicit opt-in**, while retaining its Bash 4.4 version boundary. This change leaves preset membership unchanged.

A standalone top-level `return` is deliberately still reported. Real Bash 3.2.57 and 4.3.0 reject it outside a function or sourced script, continue, then abort at the empty expansion. The corresponding guard inside a function returns before the expansion.

## Real-shell validation

The authored cases ran on Bash **3.2.57(1)-release** (`/bin/bash` on macOS), **4.3.0(1)-release** (the existing compat-matrix Linux build inside Docker), and **5.3.9(1)-release** (Homebrew). There are 27 distinct authored cases per version, 81 recorded results. The four existing `nounset-empty-array*.sh` matrix probes also ran on each version: the original `[@]` and `[*]` expansions abort with status 127 on 3.2 and 4.3, complete on 5.3, and both guarded alternatives pass on all three. No corpus script was executed. The optional existing 4.4 binary was unavailable, so no 4.4 result is claimed.

## Review regression validation

Interpreter-state counterexamples using `printf -v` and arithmetic writes to `BASH_ALIASES` were silent at the first reviewed head but aborted at the target expansion on real Bash 4.3.0. An unquoted zero-length operand under `IFS=0` also made `[` fail and skipped the exit, hiding an old-Bash abort. Regressions now require reports for these cases and their wrapped, indirect-arithmetic, integer/reference, declaration, index, slice and builtin-input variants. Command-based length proofs require an ordinary double-quoted operand; `[[ ... ]]` and direct arithmetic lengths do not undergo field splitting.

`FUNCNAME=(x)` is not an ordinary member-establishing assignment. On the tested Bash 3.2/4.3 builds it exits with status 1 before a following marker, rather than reaching the expansion as the review initially described. It is conservatively excluded from literal-assignment proofs. The corresponding 5.3 case completes.

A deterministic analysis-work regression reproduced 1,469 parser-service resolutions for 48 expansions at the first reviewed head. Filling the sibling list's entry cache on the first lookup reduced that fixture to 248 resolutions while retaining its expected 47 diagnostics. Fixtures with 24 and 96 expansions used 128 and 488 resolutions respectively. These are work counts for the fixture, not wall-clock performance claims or a general bound on all fact-set operations.

The paired corpus comparison was repeated after these repairs and remained **42 → 40**, retaining all seven classified risks on identical input bytes and identical parser diagnostics.

A further cross-statement check reproduced alias writes through indirect parameter expansion and the command-based `-v` test predicate on Bash 4.3. Dynamic test operators and field-split test arguments can reach the same named-variable evaluator. Interpreter-backed `PS4` text can also install an alias during tracing. Regressions now cover those forms and quoted scalar controls; local proofs are disabled for indirect/localized expansions, named-variable test forms, unmodeled test operators/cardinality, and writes to trace-prefix state. These are additional interpreter-state boundaries, not full flow interpretation.

A subsequent binding check confirmed that direct assignment and `printf -v` to `OPTIND` can evaluate text and install an alias on Bash 4.3. `for`/`select` bindings to `PS4`, and `for OPTIND`, reproduce the same later empty-array abort. The common intrinsic numeric profile is now shared with `quote-expansions`, while writable special setters and interpreter-backed loop names are proof barriers. Numeric output and arithmetic assignment are distinct: the tested payload does not execute through RANDOM or SECONDS on 3.2/4.3; RANDOM does evaluate it on 5.3.9, while SECONDS does not. Their special setters are conservatively fenced without claiming identical evaluation semantics. The previous quote-rule comment conflating those properties has been corrected; its numeric exemptions are unchanged.

## Complete classification

|  ID | Location                                                        | Classification | After      | Source evidence                                                                                                                                                                                       |
| --: | --------------------------------------------------------------- | -------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|   1 | `bats-core/contrib/release.sh:105:28`                           | unreachable    | retained   | FILE_REPLACEMENTS is declared with three quoted literal members immediately before the loop.                                                                                                          |
|   2 | `pyenv/libexec/pyenv-commands:34:18`                            | real risk      | retained   | paths is populated by splitting PATH. An empty PATH yields no members; there is no length guard.                                                                                                      |
|   3 | `pyenv/libexec/pyenv-commands:40:18`                            | real risk      | retained   | The other sh/no-sh branch has the same possibly empty PATH-derived paths array.                                                                                                                       |
|   4 | `pyenv/libexec/pyenv-exec:68:16`                                | unreachable    | retained   | set +u executes immediately before the for-list expansion. Sourcing hooks happens only after that one-time expansion.                                                                                 |
|   5 | `pyenv/libexec/pyenv-global:36:51`                              | unreachable    | suppressed | The expansion is in the true branch of the arithmetic array-length condition.                                                                                                                         |
|   6 | `pyenv/libexec/pyenv-global:50:19`                              | unreachable    | retained   | The fallback command chain prints at least one version or system. Inspected pyenv-version-file-read prints a nonempty safe version before returning success, otherwise returns failure.               |
|   7 | `pyenv/libexec/pyenv-init:536:10`                               | real risk      | retained   | commands is filled from pyenv-commands --sh command output without a nonempty check; missing command files can yield no members.                                                                      |
|   8 | `pyenv/libexec/pyenv-init:551:10`                               | real risk      | retained   | The pwsh heredoc expands the same unchecked command-output array as the fish branch.                                                                                                                  |
|   9 | `pyenv/libexec/pyenv-local:61:58`                               | unreachable    | retained   | The elif requires the scalar value of versions (element zero) to be nonempty before expanding the array.                                                                                              |
|  10 | `pyenv/libexec/pyenv-local:69:21`                               | unreachable    | retained   | Inspected pyenv-version-file-read returns success only with a nonempty version; its failure in this simple assignment is fatal under errexit before the expansion.                                    |
|  11 | `pyenv/libexec/pyenv-rehash:221:16`                             | unreachable    | retained   | set +u immediately precedes the one-time for-list expansion; hook sourcing is in the body.                                                                                                            |
|  12 | `pyenv/libexec/pyenv-sh-shell:115:18`                           | unreachable    | retained   | An earlier if ! ((array length)) exits on both paths of its body. This expansion therefore requires at least one versions member.                                                                     |
|  13 | `pyenv/libexec/pyenv-sh-shell:117:18`                           | unreachable    | retained   | The same zero-length early exit guards the joined expansion; the preceding pyenv-prefix command is external and cannot mutate the parent array.                                                       |
|  14 | `pyenv/libexec/pyenv-version:34:30`                             | unreachable    | suppressed | The for-list is inside the true branch of the explicit arithmetic array-length condition.                                                                                                             |
|  15 | `pyenv/libexec/pyenv-version-file-write:35:40`                  | unreachable    | retained   | An earlier if with a zero-length disjunct exits; reaching this expansion implies versions has a member.                                                                                               |
|  16 | `pyenv/libexec/pyenv-version-file-write:38:19`                  | unreachable    | retained   | The same earlier zero-length exit guards the command-substitution for-list; no intervening parent assignment empties versions.                                                                        |
|  17 | `pyenv/libexec/pyenv-version-name:35:16`                        | unreachable    | retained   | set +u immediately precedes the one-time for-list expansion; hook sourcing is in the body.                                                                                                            |
|  18 | `pyenv/libexec/pyenv-version-origin:14:16`                      | unreachable    | retained   | set +u immediately precedes the one-time for-list expansion; hook sourcing is in the body.                                                                                                            |
|  19 | `pyenv/libexec/pyenv-which:49:26`                               | unreachable    | retained   | Inspected sole remove_from_path call passes PYENV_ROOT/shims plus optional suffixes. That input has a nonempty /shims component, so read -a produces a member.                                        |
|  20 | `pyenv/libexec/pyenv-which:106:16`                              | unreachable    | retained   | set +u immediately precedes the one-time for-list expansion; hook sourcing is in the body.                                                                                                            |
|  21 | `pyenv/libexec/pyenv-which:115:21`                              | unreachable    | retained   | The for-list is inside a positive array-length test on nonexistent_versions.                                                                                                                          |
|  22 | `pyenv/plugins/pyenv-binary/libexec/pyenv-binary-install:60:18` | unreachable    | retained   | All case arms assign at least one manifest path: quoted paths, or a glob with nullglob not enabled in this script. No subsequent mutation precedes expansion.                                         |
|  23 | `dehydrated/dehydrated:501:63`                                  | real risk      | retained   | ORIGARGS can be empty in DEHYDRATED_NOOP=NOOP source/function use; load_config with configured DEHYDRATED_USER can then reach this expansion. Zero-argument standalone main exits through help first. |
|  24 | `dehydrated/dehydrated:511:88`                                  | real risk      | retained   | The user-and-group branch has the same possible empty original-argument array in sourced/function-entry use; zero-argument standalone CLI help does not reach this site.                              |
|  25 | `dehydrated/dehydrated:1222:24`                                 | real risk      | retained   | authorizations is filled only in loops over CA output or altnames. Zero inputs can leave it empty, with no length guard.                                                                              |
|  26 | `dehydrated/dehydrated:1314:38`                                 | unreachable    | retained   | The guarded num_pending_challenges count is incremented once per assigned deploy_args element; zero skips this expansion.                                                                             |
|  27 | `dehydrated/dehydrated:1375:91`                                 | unreachable    | retained   | Cleanup has the same nonzero pending-challenge guard. The validation loop does not unset or empty deploy_args.                                                                                        |
|  28 | `dehydrated/dehydrated:1841:8`                                  | unreachable    | retained   | The first quoted DOMAINS_TXT element always contributes a member. Inspected noglob_clear only changes globbing options.                                                                               |
|  29 | `brew/bin/brew:124:47`                                          | unreachable    | retained   | BIN_BREW_EXPORTED_VARS has five literal members immediately before the printf argument expansion.                                                                                                     |
|  30 | `brew/bin/brew:210:13`                                          | unreachable    | retained   | MANPAGE_VARS has five literal members immediately before the for-list expansion.                                                                                                                      |
|  31 | `brew/bin/brew:251:13`                                          | unreachable    | retained   | USED_BY_HOMEBREW_VARS has many literal members immediately before the for-list expansion.                                                                                                             |
|  32 | `brew/bin/brew:263:13`                                          | unreachable    | retained   | BIN_BREW_EXPORTED_VARS retains its literal members. Inspected env-file loader restricts assigned names and cannot overwrite this array; the intervening unset names other arrays.                     |
|  33 | `brew/bin/brew:310:13`                                          | unreachable    | retained   | ENV_VAR_NAMES is a nonempty literal array immediately before the for-list expansion.                                                                                                                  |
|  34 | `brew/bin/brew:344:23`                                          | unreachable    | retained   | PATH is set to a nonempty literal before the filtering loop and is one of ENV_VAR_NAMES. The loop therefore appends at least PATH to FILTERED_ENV.                                                    |
|  35 | `brew/package/scripts/postinstall:144:6`                        | unreachable    | retained   | Both successful user-selection branches initialize user_command with members; the other branch exits. Optional additions only append. The function uses this established array.                       |
|  36 | `brew/package/scripts/postinstall:165:2`                        | unreachable    | retained   | The established user_command array is not emptied by the intervening inspected code; optional changes only append.                                                                                    |
|  37 | `brew/package/scripts/postinstall:166:2`                        | unreachable    | retained   | Same user_command nonempty invariant as the preceding expansion.                                                                                                                                      |
|  38 | `brew/package/scripts/postinstall:169:4`                        | unreachable    | retained   | Same user_command nonempty invariant; the intervening ownership conditional does not alter it.                                                                                                        |
|  39 | `pi-hole/test/run.sh:167:17`                                    | unreachable    | retained   | Both terminal-format branches append two literal members to BATS_FLAGS; neither later function call empties it.                                                                                       |
|  40 | `pi-hole/test/run.sh:167:36`                                    | unreachable    | retained   | After shifting the label, local files receives the suite arguments. Both inspected run_suite call sites pass nonempty literal suite arrays.                                                           |
|  41 | `pi-hole/test/run.sh:175:38`                                    | unreachable    | retained   | SUITE_1 starts with six literal members and can only have another member appended.                                                                                                                    |
|  42 | `pi-hole/test/run.sh:176:38`                                    | unreachable    | retained   | SUITE_2 starts with one literal member and is not subsequently mutated.                                                                                                                               |

## Corpus revisions

- `nvm`: `699c8986710b3bdd5a9780576adc7f3ab6a377e1`
- `bats-core`: `48d8d75a836fb322cf98bd305e2db5a84c1be419`
- `pyenv`: `68a076e0a8bdbf91dc978c021392366a2d7d1bc7`
- `rbenv`: `07e9b1e297a5977298c6aadc9971ae0e9eb7f0dc`
- `n`: `f2fa928b6abc85c35455a929246330729e0febc3`
- `shunit2`: `f39734a3dd56495c2fee1d4b0925bb31082e36d2`
- `tpm`: `e261deb1b47614eed3400089ce7197dc68acc4eb`
- `dehydrated`: `48866b0e85b474e3971d6425a14212608c355c1c`
- `acme.sh`: `37d064f7b580055d3f2ddf9a9c960f754f3694d6`
- `docker-install`: `ada7a567e59b3935bd601bb21e422da50e80e376`
- `rustup`: `0b5e80144f85d70dc92d08e27bcccd4610db757e`
- `bash-it`: `72ea9e285fe1828977d1cd2bc596b901bcc57440`
- `oh-my-bash`: `94c2977eda06f230aafa9628fcd869123f01896b`
- `brew`: `86e082cb082ab7914d8ffd29685f9ccbdbbbcdbd`
- `pi-hole`: `f503a65d3a07cb71fd931389f1d3babf718249aa`
- `dokku`: `110d509db1ba68dab7efa2c1504febfb829b3875`

Paired input-list SHA-256 (JSON with sorted keys): `32c133e079a7a4a38ccb6f3a71ffe69c4d13ee08f524dc7278b272baf720b18b`.
