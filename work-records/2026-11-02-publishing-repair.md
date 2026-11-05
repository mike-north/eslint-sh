# Consumer publishing configuration repair

Release [41416811930](https://github.com/mike-north/eslint-sh/actions/runs/41416811930)
ran at `032ae890e02545433187972785e4f11b4f164c07`. Installation and builds passed;
Changesets then reported `an error occurred while publishing` followed by
`@eslint-sh/eslint-plugin: E404 undefined` and `eslint-sh: E404 undefined`.
Neither 0.4.0 package was published by that run. The logs do not establish token
expiry or the precise authorization failure.

The job used Node 22.13.0 and npm 10.9.2, injected `NPM_TOKEN`, and wrote an auth
entry to the user `.npmrc`. Both package manifests omitted repository metadata.
This repair uses release-only Node 24.14.0, matching the successful parser producer,
removes the static token configuration, and identifies each package's actual GitHub
repository and workspace directory. Compatibility CI retains `.nvmrc`. The
`push: main` trigger, `npm-publish` environment, `id-token: write`, Changesets
publish command, GitHub token, and provenance setting remain intact.

## Actual publishing path and authorization boundary

Installed Changesets 2.31.1 detects this pnpm workspace and invokes `pnpm publish`,
forwarding `process.env`. The active Corepack pnpm 11.12.0 publishes natively;
it does **not** delegate this publication to the installed npm CLI. Its
`createPublishOptions` attempts package-specific OIDC exchange and replaces any
configured token on success. GitHub's OIDC request environment reaches this path.
A global pnpm 10 installation has a different npm-delegating implementation and
is not evidence about this job.

Therefore npm 10.9.2 was not the actual publisher, and the old static token did not
suppress successful OIDC authentication. The runtime pin aligns the release with
the working producer; it is not presented as proof of the earlier failure's cause.
Removing the token makes the intended workflow independent of stored credentials.
The exact Changesets action revision used by the failed run,
`a45c4d594aa4e2c509dc14a9f2b3b67ba3780d0d`, writes registry authentication only when
`NPM_TOKEN` is present and supports the OIDC environment when that variable is absent.

Each package needs an npm trusted publisher matching repository
`mike-north/eslint-sh`, workflow `release.yml`, environment `npm-publish`, and
publish permission. After the owner's setup, the release coordinator read both
records and confirmed these settings. This branch changes no npm trust/access
settings or credentials. A successful automatic workflow and readable registry
versions remain necessary to establish publication. See npm's
[trusted publishing requirements](https://docs.npmjs.com/trusted-publishers/)
for repository metadata and workflow identity matching.

## Tests first and validation

`scripts/release-configuration.test.mjs` was added before the repair. Its four
checks failed against the original files: explicit publishing runtime, absence of
static token configuration, and each package's repository identity. All four pass
afterward and run through the root `pnpm test` command. The tests do not freeze
future package versions or attempt authentication.

On Node 24.14.0 / pnpm 11.12.0, frozen installation and uncached build/check/test
passed. Checks include API reports and generated documentation drift. Ordinary
tests passed 178 plugin cases (two explicit candidate-only cases skipped), three
umbrella cases, two docs harness cases, and the four new configuration cases.
No generated API/documentation changes resulted. Local red/green and full gate
logs are retained under `scratch/publishing-repair/`.

Both package versions remain 0.4.0; the lockfile and dependencies are unchanged.
No active release changeset is added because this repairs CI/package metadata for
the pending versions. No manual publication or merge is performed by this branch's
implementer. Release B remains separately staged.

## Review correction: action-step boundaries

Copilot identified that the Changesets assertions could consume text from later
workflow steps. Three adversarial cases now move, respectively, the publish
command, GitHub token expression, and provenance setting into the following
unrelated step. Each failed before the boundary fix with a missing expected
exception. A small shared action-step extractor now bounds both setup-node and
Changesets; all seven configuration tests pass. The runtime test name also states
the independent runtime pin without implying npm performs the native pnpm publish.
No workflow or package behavior changed in this review correction.
