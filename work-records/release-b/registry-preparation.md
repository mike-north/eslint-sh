# Release B preparation after published consumer A

This preparation snapshot is followed by [completed registry validation](./registry-validation.md).
The publication and validation prerequisites described below are now satisfied
locally; final remote review/CI and consumer release are separate steps.

Merged released consumer main `819c00f1888d04e8636edf5c10abda345ce85923`
into the separate B branch. This carries the published 0.4.0 package versions,
changelogs, real parser 0.4.0 lockfile, consumed A changesets, repository metadata,
OIDC workflow configuration, and seven publishing-configuration tests. The existing
B printed-fix tests and parser dependency floor `^0.5.0` remain intact.

Only the staged B minor note is active at `.changeset/printed-fix-consumer.md`.
It requests the next 0.5.0 release for both packages; package versions remain 0.4.0
until the ordinary Changesets release PR. The old staged copy is retained as a work
record, not an additional active note. PR 105 is retargeted to main. The conflict
in CANDIDATE-VALIDATION.md was reconciled to distinguish successful A registry
acceptance from B's still-pending real 0.5.0 installation.

Published A acceptance is retained in
[release-a-published-acceptance.json](./release-a-published-acceptance.json).
The first three attempts encountered a scoped-plugin tarball 404 despite readable
metadata. The same URL subsequently recovered without a publishing/configuration
change. A fresh npm-only install then resolved umbrella/plugin/parser 0.4.0,
verified all three registry integrities, all 44 plugin and 8 umbrella packed-file
bytes, and all 74 parser assets. The cold lint completed synchronously with one
parse-with-positions operation, exact emoji/CJK/combining-text ranges and columns,
and the expected malformed-input diagnostic. Both packages were public. This
establishes the A prerequisite only; it does not substitute for B's printed-fix gate.

Producer B implementation has merged, but real parser 0.5.0 publication and B's
registry lock refresh are still pending at this preparation stage. No future
registry integrity has been invented. Full frozen-install/build/check/test and
both exact-artifact B receipts must run against the published 0.5.0 package before
pushing B as ready for review or merging it. No B merge, manual publication, trust
change, or access change is performed here.
