# Validate a local sh-ast candidate

Candidate validation identifies built bytes, not just a version or source revision.
Run this workflow in a disposable consumer worktree; retain its exact commit and
patch. `pnpm link` can alter the root manifest, workspace overrides, and lockfile.
Do not apply those local overrides to the ordinary development checkout or commit
them as a dependency update.

## Receipt contract

Set `SH_AST_CANDIDATE_RECEIPT` to an absolute JSON file path. The dedicated
`pnpm run test:candidate` command fails if that configuration is absent, malformed,
or does not match the supplied tarball. The receipt has this shape:

```json
{
  "schemaVersion": 1,
  "packageDir": "/absolute/built/sh-ast/package",
  "tarballPath": "/absolute/artifacts/sh-ast.tgz",
  "tarballSha256": "64 lowercase hexadecimal digits",
  "sourceCommit": "40 lowercase hexadecimal digits",
  "sourcePatchSha256": "64 lowercase hexadecimal digits",
  "sourceUntrackedFiles": {},
  "files": {}
}
```

`sourcePatchSha256` hashes `git diff HEAD --binary`, including the empty diff when
clean. `sourceUntrackedFiles` maps every relevant untracked source path to its
SHA-256. These source fields record producer provenance; the consumer does not
claim to reproduce the package from them. File hashes establish the actual build.

`files` maps package-relative paths to SHA-256 hashes of their bytes. It must
contain the complete `dist/` inventory, generated `.js` and `.d.ts` files,
`package.json`, `shim/sh-ast.wasm`, and `shim/wasm_exec.js`. Missing, changed, or
unexpected code assets fail validation. The inventory
rules are implemented in `packages/eslint-plugin/test/candidate/receipt.ts`;
these artifact checks do not establish upstream parser fidelity. The producer
must pack the same built bytes and record the tarball hash independently.

## Run the gate

1. Build and validate sh-ast, including its WASM and generated declarations, then
   pack the candidate. Record the source identity, built-file hashes, tarball hash,
   and toolchain in the receipt and retained build evidence.
2. Install the consumer's locked dependencies and link the exact built package:
   `pnpm --dir "$consumer_dir/packages/eslint-plugin" link "$package_dir"`.
   Inventory pnpm's metadata changes and retain them until candidate validation
   finishes. Restoring manifests can trigger pnpm's automatic dependency repair
   on the next command and reset the link to the registry. Receipt assertions
   detect that reset. With pnpm 11, `pnpm_config_verify_deps_before_run=false`
   disables that automatic repair for the process and its nested pnpm commands.
   Verify the setting with `pnpm config get verifyDepsBeforeRun`, then restore
   temporary link metadata while retaining the installed link for checks. Keep
   the receipt assertion active; do not include local path overrides in commits.
3. Build/check the consumer with Nx caching disabled. For intentional public API
   changes, regenerate API reports and documentation before final checks.
4. Run `SH_AST_CANDIDATE_RECEIPT=/absolute/receipt.json pnpm run test:candidate`.
   It runs the plugin suite, including fresh-process first-lint acceptance and
   the packed-plugin tutorial, followed by the umbrella package tests. Retain
   command output together with the receipt and consumer source identity.
5. Run remaining workspace checks such as documentation drift; this gate does
   not substitute for repository build/check requirements.

The linked probe resolves sh-ast from the actual plugin importer and requires
both the declared package location and matching hashes. It starts a new process
and verifies the first real ESLint lint completes before a queued microtask and
reports a nested source node. It does not prewarm the parser.

The installed fixture verifies the candidate tarball before installation, then
uses an npm override for the plugin's transitive sh-ast dependency. It still adds
no direct sh-ast dependency, preserving the tutorial's re-export reachability
check. It verifies hashes from the installed plugin's resolution and repeats the
fresh-process lint. A workspace link alone cannot establish this boundary.

Both processes then import the parser through that same plugin importer and run
a real printed fix. A separate parse of `printf '%s\n' 'old 🎉'` is edited through
public `walk`, printed as an entire File through `printSync`, and passed to
`Linter.verifyAndFix` as a full-source replacement. The probe checks the unchanged
format argument, the new final argument, original lint-view/cache stability, and a
stable second fix pass. The observed printer operation is included in each
receipt. The original first-lint assertion remains exactly one
`parse-with-positions` operation; editing operations are recorded separately.

The accepted traversal contract keeps ordinary TypeScript arrays with explicit
mutation limits. This probe edits a quoted-text field; it does not create holes
within an active list's captured extent, shrink below that extent, or assume Go
slice capacity, separately resliced backing storage, or Comment value-slot
identity. Dense reordering uses live slots and can skip or revisit moved objects;
ordinary JavaScript aliases remain shared. It therefore validates the selected supported
field-edit path without claiming unrestricted Go heap-mutation equivalence.

Unconfigured ordinary tests use the declared registry dependency and skip only the two
candidate receipt assertions. The whole-file printed-fix and Word-range behavior
cases are unconditional, including in ordinary CI. They are not evidence that a local candidate passed.
Refresh the receipt after every rebuild; no publication is performed by this gate.

## Registry integration

The Release B consumer requires `sh-ast: ^0.5.0`. Public traversal and printing are
required by its real rule acceptance cases; keeping a 0.4 floor would allow an
ordinary lockfile to select a parser without those capabilities. There is no new
consumer public API, but the dependency floor is a shipped compatibility change.

Release A's producer and consumer 0.4.0 packages are published and their ordinary
registry installation passed. Its genuine 0.4.0 lockfile and acceptance records
are retained; see [the parser registry validation](../work-records/2026-11-02-registry-release-a.md)
and [the published consumer acceptance](../work-records/release-b/release-a-published-acceptance.json).
Those A records are prerequisites, not evidence for B's traversal and printing.

The producer's 0.5.0 package is now published. The lockfile records its actual
registry integrity, ordinary frozen installation and uncached build/check/test
pass, and exact-artifact checks bind both the actual plugin importer and a fresh
packed-plugin installation to that registry tarball. Both cold paths verify the
whole-File printed fix, intended meaning after reparse, stable second pass, and
unchanged original views; see [B's registry validation](../work-records/release-b/registry-validation.md).
Candidate receipts remain historical evidence and are not relabeled as published
artifacts. Future producer updates require a new genuine registry lock and the
same installation and acceptance gates; no future integrity is invented.

A's three changesets have been consumed. The staged B minor note is now active at
`.changeset/printed-fix-consumer.md`, targeting the next 0.5.0 release for both
consumer packages. PR 105 targets main after A's released main is merged into this
branch. Its producer-publication and local registry-acceptance prerequisites are now
satisfied; final remote review/CI and the consumer release remain separate steps.
