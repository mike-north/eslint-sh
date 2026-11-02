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

Unconfigured ordinary tests remain registry-baseline coverage and skip the two
candidate-only assertions. They are not evidence that a local candidate passed.
Refresh the receipt after every rebuild; no publication is performed by this gate.

## Registry integration

The faithful adapter requires `sh-ast: ^0.4.0`. The lockfile now resolves the
published 0.4.0 artifact using its actual registry integrity. Ordinary frozen
installation, uncached build/check/test, and the packed tutorial installation
without a parser override have passed. Exact artifact checks additionally bind
the real plugin importer and a fresh packed-plugin installation to that published
tarball; see [the registry validation record](../work-records/2026-11-02-registry-release-a.md).

For future unpublished producer versions, candidate checks use a supplied exact
tarball and local link/override; they do not establish a clean registry
installation. After publication, refresh the lockfile against the actual registry
integrity and rerun the normal installation and gates before merging or releasing
the consumer change. Never invent future integrity or retain an old dependency
range as if it supported the new API.
