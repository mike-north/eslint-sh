# Release B printed-fix consumer work

Current acceptance is [the published 0.5.0 registry validation](./registry-validation.md).
The original branch and unpublished prerequisites below are historical; A is
published, its notes are consumed, and only B's minor changeset is active.
Both ordinary registry gates and the new exact-artifact printed-fix receipts pass.

This branch starts from Release A consumer `84a85e6efdd236165879104a4e52fb68377f7381` in a separate checkout. Release A's original worktree, PR 104 and acceptance evidence remain unchanged. Release B owns new printed-fix acceptance; an A receipt is not B acceptance.

## Required behavior

The test-only rule parses a separate editable tree, selects one printf call through public traversal, changes only its final single-quoted argument from `old 🎉` to `new 🎉`, and invokes the public printer. The core case prints the entire File and gives real ESLint a full-source replacement. Reparse verifies one printf with three arguments, the same `%s\n` format, only the intended argument change, and a stable second pass.

Additional cases print a Word and replace its original UTF-16 source range. They preserve surrounding comments, a heredoc, operators, Unicode and CRLF byte for byte. An identical quoted argument belonging to a different command must not be selected. The original raw lint tree, projected source view, position snapshot, parent relationships and cached traversal remain unchanged.

Both linked and fresh npm-installed probes resolve the parser from the actual plugin importer, verify every candidate asset hash, retain the one-operation synchronous first-lint check, and run the whole-file printed fix with a separate operation record. The installed tutorial still has no direct sh-ast dependency. Ordinary CI runs the behavior cases unconditionally; only candidate-specific receipt assertions require configuration.

## Tests first

- The initial two capability tests failed against the frozen A package because `walk` and `printSync` were absent (`scratch/release-b-bootstrap/public-api-before.log`).
- Ten C5 behavior/capability cases then failed against the same actual A package (`c5-public-api-before.log`). An eleventh case subsequently constrains matching an identical quoted value to its correct source occurrence.
- Both new receipt assertions failed because the old cold probe emitted no printed-fix observation, while all three packaged tutorial cases passed (`receipts-observation-before.log`). The earlier `receipts-before.log` was a missing-build setup failure and is not behavioral evidence.
- These failures preceded the integrated candidate validation recorded below. The human has since accepted ordinary arrays with explicit traversal-mutation limits; the finalized candidate receipt refresh is recorded below.

## Original release and installation prerequisites (historical)

The supervisor approved requiring sh-ast `^0.5.0` in this B branch. A 0.4 dependency could satisfy installation while lacking the two public operations required by C5. No parser alias or skipped C5 case is used to obscure that difference. The existing lockfile remains the historical 0.3 artifact until real producer publication; no future registry integrity is invented. Exact candidate overrides permit local validation but do not establish a clean frozen registry installation.

The B consumer minor note is staged in `changeset.md` beside this record, outside `.changeset`. Activate it only after A is published and its existing changesets are consumed. The B draft PR must target `codex/consumer-candidate-gate`, not main. No publication, release tag or merge is authorized.

## Bounded measurement plan

Reuse retained A representative-1/50 and nested-8/64 fixtures with their original hashes and one uniquely editable printf inserted. Measure public walk and print after parsing, explicitly labeled first-operation with a warm engine. Measure first real verifyAndFix in a separate cold process. Each mode uses a first sample plus three warm repeats, retaining markers, exact intended edit, stable second pass, real bridge operation names and payload sizes, and artifact hashes. Each print/fix must invoke the printer once and perform no per-node live-bound operations. There is no A printing baseline or invented latency threshold.

## Preliminary print-only integration

The locally Linux-built printer package is frozen under `scratch/print-preliminary/`:

- Producer source `0e986dd520b736055c00bbd13a4e19fe2ee02415` with source patch SHA-256 `69d2d978b6b3747e02d14654051a53c9868c9a7fd88fbdfc988d66d0924cbc62` and the producer's recorded untracked type-test inventory. This is a dirty-source preliminary build, not canonical CI provenance.
- Tarball SHA-256 `62ec250b046543a3e352d7d2e6ef5c61a13916952bfcf5b6a23257c2b1cda9e1`.
- WASM SHA-256 `fd1ee7cd380abac985c4732a0a4e831a671b3907b6af83ba0e0e1c6ffe3ffad4`.
- All 82 code assets match the receipt from both the linked plugin importer and a fresh npm-installed plugin importer. The latter uses only eslint and the packed plugin as direct dependencies, with an explicit transitive parser override.

Public Walk was absent from that print-only package. At that stage the unchanged C5 suite passed its printer-capability assertion, while ten Walk-dependent tests awaited that API. The integrated results below supersede that pending state. A separately labeled print-only diagnostic selects known fixture AST paths directly; it neither implements Walk nor substitutes for final C5 acceptance. Its first run against A failed because printSync was absent.

That diagnostic passes six real ESLint fixes in both installation paths: whole-File replacement, plus Word replacement with comments, heredoc, operators, Unicode/CRLF, and an identical unrelated quoted argument. Each fix reparses the intended printf arguments, retains the original snapshot/view/traversal, and stabilizes on the next pass. Each measured fix observes exactly `parse-with-positions`, `parse`, `print`, `parse-with-positions`, `parse`, with one actual print and no per-node bounds work. The initial cold lint in each process still observes exactly one `parse-with-positions` operation and completes synchronously. Full JSON observations and the diagnostic script remain in the frozen scratch directory.

The uncached consumer build, 175 non-candidate plugin tests, three installed tutorial cases, three umbrella tests, and two documentation-drift harness cases pass against these exact preliminary bytes. This historical print-only result did not establish the later public-Walk C5 suite or full Release B acceptance. The subsequent integrated and canonical results follow below.

## Earlier integrated and canonical candidate validation

All eleven C5/API tests passed through the earlier integrated public Walk and printSync. The configured candidate gate passes all 191 plugin tests across 27 files and all three umbrella tests. The literal root `pnpm test` command also passes with the exact receipt configured, including both documentation-drift harness cases. Uncached build and complete checks pass: lint, types, API reports, formatting, dependency analysis and documentation drift.

At that stage the integrated provisional tarball and canonical tarball were byte-identical: `ba0b721a37c5548b9645e9681d06d7adc749a8a5796424f58f73e5a5673a2888`. Each of the 98 code-asset hashes also matches. That earlier canonical source was clean `345dc64afc31fc2d4a002bba3052a78623501ca5`, with empty diff hash `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` and no untracked producer files. Canonical WASM comes from workflow `41392692403`, artifact `13118106999`, with ZIP SHA-256 `3670c5149531c727dfeec679dc2d2e05ef142388df268fd1ccffad658e53c629` and WASM SHA-256 `fd1ee7cd380abac985c4732a0a4e831a671b3907b6af83ba0e0e1c6ffe3ffad4`.

Both linked and fresh npm-installed receipts were rerun against that earlier canonical path/provenance, together with all eleven C5 tests: sixteen focused cases passed. Both actual plugin importers match every asset hash, retain the original cold synchronous lint with exactly one `parse-with-positions` operation, and execute the whole-File printed fix. The fix changes the intended final quoted argument, reparses one printf with exactly three arguments and unchanged format, preserves the original lint view/cache, and reaches a stable second pass. The installed directory is removed only after verification. Those earlier observations remain in the historical raw logs and provisional records. The current receipt/provenance/observations beside this record now identify the finalized candidate below.

The bounded four-fixture measurements cover 36 fresh processes and 144 timed samples. Because the canonical package is byte-identical, the original measurements are retained unchanged and reused with that identity proof. Public walk makes no bridge calls; each print uses one whole-tree operation; each real fix uses one print, two source-view parses and two editable parses, with no per-node bounds calls. All fixture markers, intended changes and stable passes hold. The earlier raw observations remain preserved beside [the performance report](performance/REPORT.md), which now reports a fresh finalized-candidate run.

This section records the earlier canonical candidate validation. The human has now accepted ordinary arrays with explicit traversal-mutation limits. Release B remains a draft candidate with the dependency lockfile and staged publication prerequisites above; the former storage-choice blocker is resolved. Nothing here authorizes publication or merge.

## Concrete registry-install prerequisite

At `2026-11-02T05:21:26Z`, an isolated copy of commit `b0880e31ac4939010c9d67c992445893b34eff58`'s root/package manifests, workspace configuration and lockfile failed `pnpm install --frozen-lockfile --ignore-scripts --offline` with exit 1 and `ERR_PNPM_OUTDATED_LOCKFILE`. The exact reported mismatch is `sh-ast (lockfile: ^0.3.0, manifest: ^0.5.0)`. The probe used its own directory and store; the validated candidate link was identical before and after. No attempted repair touched the working checkout or invented future registry integrity.

A fresh query to `https://registry.npmjs.org/` returned npm `E404`, `No match found for version 0.5.0`. Published versions were 0.0.0, 0.1.0, 0.2.0, 0.3.0 and 0.3.1; latest was 0.3.1. Thus refreshing the lockfile from the intended 0.5 release was unavailable at this observation. The full command output, version result, exact copied inputs and link check are retained in [install-prerequisite.json](install-prerequisite.json).

The existing remote CI workflow targets PRs against main, so draft PR 105 has no remote CI runs. Broadening that base filter alone would still fail before the tests because its frozen installation cannot resolve the committed manifest/lockfile state. The workflow therefore remains unchanged. Exact local candidate gates are the current evidence; they do not establish green remote CI or an ordinary registry installation. After the staged upstream publications, regenerate the lockfile from the real artifact, then rerun frozen installation and normal CI before merge or release.

## Accepted traversal boundary

The human selected ordinary TypeScript arrays with explicit traversal-mutation limits. Supported callbacks can edit node fields, replace later existing children, prune an occurrence, and synchronously reenter the walker. Each active list retains its initial array reference and length while reading later existing slots live. Appending does not extend that active traversal, and replacing an owner field does not retarget an already active list.

The binding does not represent Go slice capacity, shared or resliced backing storage, or Comment value-slot addresses. Every index in an active list's captured extent must remain present. Creating holes or shrinking below that extent is outside the supported mutation contract and is not automatically rejected; removing appended slots beyond that extent is permitted. Dense reordering follows live reads and can skip or revisit moved objects, without a unique-object visitation promise. Ordinary JavaScript aliases remain shared. Ordinary JavaScript object identity applies when an array slot is replaced; a previously retained Comment object does not become the replacement value. Rules can assign a replacement list or apply collected structural edits after traversal. C5's separate-tree quoted-field edit is within the accepted boundary.

Copilot's review of PR 105 landed on 2026-11-01 local time with no actionable findings. Its earlier summary described the then-pending storage choice; that decision has since been resolved. The finalized producer package changes public documentation and the error-field declaration. Its refreshed receipts and measurements follow.

## Finalized candidate receipts and measurements

The finalized producer source is clean `4c69b7dfed64f9cfc1964ea04ede16f82ba6e6e5`, with an empty diff and no untracked source files. Tarball SHA-256 is `9c7d46ad9bd5906616bd4a8bd6da6ce82d06362ae931a013c2d49ba6592a6116`; canonical WASM remains `fd1ee7cd380abac985c4732a0a4e831a671b3907b6af83ba0e0e1c6ffe3ffad4`. The candidate inventory still contains 98 code assets. Independent comparison of every packed file confirmed nine code/declaration/map changes plus README, matching the producer's inventory in [final-package-changes.json](final-package-changes.json). No byte-identity claim is made between this package and the preceding tarball.

Fresh linked and npm-installed probes resolved the candidate through the actual plugin importer and checked all 98 asset hashes. Both first lints complete synchronously with one `parse-with-positions` call. The whole-File fix changes the intended argument, preserves the original view/cache, reparses the intended meaning and reaches a stable second pass. The full configured run passes 191 plugin tests, three umbrella tests and two documentation-drift harness cases; uncached build and complete checks pass. A separate focused run passes all eleven C5/API cases plus the two receipt and three tutorial cases. Because the current test reporter suppresses successful console output, the five receipt/tutorial cases were additionally run with console interception disabled; both actual JSON observations were exposed and retained in [candidate-observations.json](candidate-observations.json).

The new package also received a fresh bounded run of 36 processes and 144 samples using the same four fixtures and outcome assertions. All medians were independently recomputed from the retained samples. Walk used zero bridge operations, print one, and each timed fix five; receipt observations include three additional verification operations. Every intended edit, marker and stable-pass assertion passed. The older samples remain unchanged and clearly labeled; the current [performance report](performance/REPORT.md) links both runs and names their distinct package identities.

Candidate validation disables pnpm's automatic install-before-run behavior only for those command processes (`pnpm_config_verify_deps_before_run=false`), preserving the intentional exact local parser link. It does not bypass candidate hash checks or establish a successful frozen registry installation. The recorded unpublished-version and lockfile prerequisites remain external release gates. No consumer runtime or test implementation changed during this finalization; consumer source associations and fixture logic retain their reviewed behavior.
