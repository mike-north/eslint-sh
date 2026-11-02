# Release B validation against published sh-ast 0.5.0

The consumer now resolves the published `sh-ast@0.5.0` through its ordinary
`^0.5.0` dependency. Its actual registry lock and frozen installation pass. The
previous candidate link was replaced by the normal pnpm registry installation at
`node_modules/.pnpm/sh-ast@0.5.0/node_modules/sh-ast`. No local dependency override
remains in the manifest, workspace configuration, or lockfile.

## Artifact identity

- Producer release commit: `1301d55d0692170a407e96d3a58c6ee561c183b4`.
- Successful Release workflow: [41498664920](https://github.com/mike-north/sh-ast/actions/runs/41498664920).
- Registry tarball SHA-256: `ad14e8fbde585f010e75aa4e93ec59ab1d9b368ed120da659ecff81bda49924f`.
- Registry integrity: `sha512-0SR7ifUpOvP8QWrbFcgyORHxenTYaPlMqlF4tL6UivjFH529FzUcwlNuCGMImcOgd35KbrCOq2lsnUne3ZqnrQ==`.
- WASM SHA-256: `fd1ee7cd380abac985c4732a0a4e831a671b3907b6af83ba0e0e1c6ffe3ffad4`.

The downloaded tarball's SHA-512 was independently computed and matched registry
metadata. The 98-code-asset inventory has no additions or removals relative to the
accepted final candidate `9c7d46ad`. All JavaScript, WASM, source maps and generated
assets match. The two changed files are `dist/syntax-walk.d.ts` (comment grammar:
`Distinct` to `distinct`) and `package.json` (version 0.5.0, omitted prepack script,
key order and terminal newline). The old candidate and performance records remain
unchanged; this validation does not claim a new performance measurement run.

npm metadata supplies no `gitHead`. The source label in this receipt associates
the artifact with the successful release workflow's merge commit; empty source
patch/untracked fields describe that committed CI source. They do not claim npm
supplied source identity or that this consumer reproduced the package from source.
Actual tested bytes are bound by the independent inventory. See
[provenance](./registry-provenance.json), [receipt](./registry-receipt.json), and
[actual observations](./registry-observations.json). The coordinator separately
accepted 145 producer tests across 11 existing files against the published package.

## Installation and real ESLint acceptance

`pnpm install --lockfile-only` generated the real 0.5.0 integrity; no other
package version changed. pnpm added only the exact owned `sh-ast@0.5.0` version to
the existing minimum-release-age exception. No global policy was disabled.
`pnpm install --frozen-lockfile` then installed that registry artifact.

The ordinary unconfigured test run used the normal registry dependency. Its fresh
npm tutorial fixture installed only the packed plugin and ESLint without any
parser override or direct parser dependency. The whole-File and Word-range
printed-fix cases ran unconditionally against 0.5.0.

A separate configured gate verified all 98 assets from both the real workspace
plugin importer and a fresh packed-plugin installation supplied with the exact
downloaded registry tarball as a transitive override. The existing harness calls
its workspace path assertion “linked”; it resolves to the actual pnpm registry
package here. Both cold processes completed their first lint synchronously with
exactly one `parse-with-positions` operation and nested `candidate:hello` report.
Both then applied the real whole-File printed fix synchronously, reparsed precisely
`['printf', '%s\\n', 'new 🎉']`, reached a stable second pass, and preserved the
original lint tree, parent relationships, source text and traversal cache. The
separate printed-fix verification records eight bridge operations including print;
it does not relabel that total as the one-operation first-lint observation.

The Word-range cases also preserve neighboring comments, heredocs, operators,
Unicode/CRLF and an unrelated identical quoted argument. These checks exercise
the accepted field-edit path; they do not extend the documented ordinary-array
traversal-mutation limits or claim unrestricted Go storage equivalence.

Results on Node 24.14.0 / pnpm 11.12.0, with Nx caching disabled:

- Build and full check passed, including lint, types, API reports, formatting,
  dependency checks and generated documentation drift.
- Ordinary test: 189 plugin tests passed; only the two explicit candidate receipt
  tests skipped. Three umbrella tests, two docs harness cases, and seven publishing
  configuration tests passed.
- Configured `test:candidate`: all 191 plugin tests and three umbrella tests passed.
- Visible cold-receipt run: five tests passed and both JSON observations were retained.

Logs and downloaded bytes are retained under `scratch/registry-release-b/`.
The temporary packed fixture was removed after successful test teardown. Both
consumer package versions remain 0.4.0 and only B's minor changeset is active,
requesting 0.5.0 from the ordinary Changesets release pipeline. Consumer A's actual
published acceptance is retained separately. Final remote review/CI, merge,
automatic consumer publication, and post-publication smoke remain separate steps;
no manual publishing or trust/access changes are performed here.
