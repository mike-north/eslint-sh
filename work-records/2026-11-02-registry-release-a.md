# Published parser integration for consumer Release A

The faithful adapter now installs the published `sh-ast@0.4.0` through its ordinary
`^0.4.0` registry dependency. The lockfile records the real registry integrity,
and frozen installation replaced the earlier candidate symlink with the pnpm
registry package. Consumer implementation source remains `84a85e6`; this follow-up
changes dependency resolution and evidence, with no adapter or public API changes.

## Artifact identity and provenance

- Producer Release workflow: [41414457666](https://github.com/mike-north/sh-ast/actions/runs/41414457666),
  run at release commit `5865f1426095e5dab3a98999036f23cc585616a0`.
- Registry artifact: `sh-ast@0.4.0`.
- Tarball SHA-256: `16ba4818153950a0e3a5e1c4f96ef87bc6100eba91b05f95b8ebe129d0996f68`.
- Registry integrity: `sha512-hDi3EXVabdlo+ROzVoKgBLkN/oNQSgn+iYmv2C/6SQrr6Vsl/YKhD/V7J4WCSNjnO17sBts76WNGCP6P4M/iJQ==`.
- WASM SHA-256: `a9603b3c9d939e2bca2b093cd7bdbd7ee77fa55a5e882c56db275a7ecb943e4c`.

The 74-asset inventory has no additions or removals relative to the accepted
snapshot candidate `2b5d30fc`. Every JavaScript, declaration, source map, generated
asset, and WASM byte matches. Only `package.json` differs: version 0.4.0, omitted
`prepack` script, key ordering, and terminal newline. The full registry tarball
SHA-512 was independently computed and matched npm metadata before testing.

The registry metadata supplies no `gitHead`. The receipt's source commit is the
successful release workflow's commit; its empty patch/untracked fields describe
that committed source. These labels do not claim that npm supplied source identity
or that this consumer reproduced the package from source. The independently
computed artifact inventory establishes the actual tested bytes. See
[provenance](./release-a-registry-provenance.json),
[receipt](./release-a-registry-receipt.json), and
[observations](./release-a-registry-observations.json).

## Installation and acceptance

`pnpm install --lockfile-only` obtained the published dependency and generated the
real integrity. pnpm 11.12.0 also added `sh-ast@0.4.0` to its existing narrow
minimum-release-age exception; no global policy was disabled. Regeneration
normalized existing TypeScript ESLint `supports-color` peer snapshot keys and
refreshed the existing ESLint 9 deprecation metadata. No other dependency version
changed, and no local path override remains.

`pnpm install --frozen-lockfile` passed. The actual plugin importer resolves to
`node_modules/.pnpm/sh-ast@0.4.0/node_modules/sh-ast`, with every receipt asset
verified there. The full ordinary test run had no `SH_AST_CANDIDATE_RECEIPT`
configuration: the packed tutorial fixture installed only the plugin and ESLint,
with no parser override or direct parser dependency. Its CommonJS tutorial loaded,
reported `rm -rf`, and remained silent for the clean script.

A separate configured artifact gate checked both the actual registry importer and
a fresh packed-plugin install with the exact downloaded registry tarball as a
transitive override. Both cold processes verified every asset, completed their
first real lint synchronously, reported nested `candidate:hello`, and observed
exactly one `parse-with-positions` operation. The existing gate calls its
workspace path check “linked”; here that checked path is the actual pnpm registry
installation. The temporary packed installation was removed after successful test
teardown, so its recorded path is historical evidence.

Results on Node 24.14.0 / pnpm 11.12.0, with Nx caching disabled:

- `pnpm build`: passed.
- `pnpm check`: passed, including lint, types, API reports, formatting, dependency
  checks, and generated documentation drift.
- Ordinary `pnpm test`: 178 plugin tests passed; only the two explicitly configured
  candidate tests skipped. All 3 umbrella tests and both docs harness cases passed.
- Configured `pnpm test:candidate`: all 180 plugin tests and 3 umbrella tests passed.
- Visible cold-receipt run: 5 tests passed; both JSON observations were retained.

Logs and downloaded bytes are retained locally under `scratch/registry-release-a/`.
Previous candidate and provisional evidence remain unchanged. This record proves
consumer registry integration; merging and publishing the consumer remain separate
steps owned by the release coordinator. Release B remains separately staged.
