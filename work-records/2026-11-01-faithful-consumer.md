# Faithful syntax consumer migration

The ESLint adapter owns lowercase field names, UTF-16 source spans/locations,
comment traversal, selector child relationships, and synthetic views for auxiliary
syntax records. Real view nodes retain raw syntax identity in a WeakMap without
mutating upstream syntax. `resolveWord` unwraps the associated raw Word and rejects
fabricated views. Dialect labels map to exported numeric variants and the adapter
explicitly requests comments. Public ShellNode/File/Comment/Position types describe
this consumer view; raw syntax remains the parser's responsibility.

## Tests first and preliminary evidence

The valid empty/whitespace/comment-only tests first failed the old adapter; Unicode
diagnostic and real-fixer fixtures establish precise intended outcomes. Source
coordinate tests first failed for the missing implementation, then passed nine
hand-derived cases including emoji, CJK, combining marks, CRLF and invalid offsets.
Syntax-view tests first failed for the missing adapter and now assert raw identity,
no raw mutation, source spans, empty root behavior and auxiliary child reachability.

With the preliminary producer tarball (manifest 0.3.1, faithful runtime), the
consumer build passes and 170 non-installed runtime tests pass. Forty-seven focused
adapter/directive/tutorial/diagnostic cases are included in that total. The linked
fresh-process lint completed synchronously before a queued microtask and emitted
the nested `candidate:hello` report. Exact preliminary tarball SHA-256:
`04b915a9d43de68ad56e9b3c84e090a2e09d01f81f8f84ef95d965bc66c5a019`.
Source labels in that preliminary receipt are a later observation, not an exact
frozen producer build-source identity. Evidence remains in
`scratch/faithful-preliminary/`; this is not final candidate acceptance.

Package lint/type/API checks and workspace formatting/dependency checks passed
with temporary link metadata restored. The docs drift check requires generated
docs to be committed, so it is rerun after this commit. Public API reports and
docs were regenerated. A private closure annotation triggers the API-export lint
rule despite not appearing in an exported signature; its narrow suppression
explains that scope rather than exporting an unused type.

Flat-source smoke timings were 29 ms for cold one-line lint, then 99/434/826 ms for
100/500/1000 lines. These are local observations, not a performance budget or a
claim about deeply nested trees; each node-bound operation can serialize a subtree.

## Integration prerequisite

The manifest requires sh-ast ^0.4.0. The lockfile still contains the previous
^0.3.0 specifier and 0.3.0 artifact because 0.4.0 is not yet published. No future
registry integrity is fabricated. Explicit candidate overrides supply the real
bytes during validation. Refresh the lockfile from the published artifact and
rerun an ordinary frozen installation before merging/releasing this consumer.
No publication, push or merge was performed. Final producer receipt and both
consumer installation paths remain a separate acceptance step.

## Review correction: overflowed diagnostic text

Independent review reproduced `long.sh:1:?:` in a fatal message after a 17,000-byte
word. A real-language regression first failed on that leaked prefix while already
confirming the correct UTF-16 column 17007. Prefix removal now accepts upstream's
`?` display components as well as numbers; location still comes from the structured
byte offset. The regression and existing diagnostic cases pass (10 tests), and
package lint passes. Preliminary full uncached checks had also passed after the
adapter/docs commit, along with three umbrella tests and both docs-drift harness
cases. Final frozen candidate acceptance remains pending.

## Pre-optimization frozen candidate validation (superseded)

The pre-optimization candidate was validated against consumer code commit `c3a592d` (following
adapter `7974a51` and gate scaffold `3d1a3aa`). No adapter changes were needed for
the producer's final typed-nil unions. The tested producer identity is:

- Source commit: `d1531f1a59c5f6a9bb6dbcab995c9ae7c72367d0`.
- Source diff SHA-256: `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`
  (empty diff); no untracked source files.
- Candidate tarball SHA-256: `740110701a41a54608a948d7649d4c8ebffeb571df70e6d996facdfb9c40c16c`.
- WASM SHA-256: `dc3ab066216b87d4131672d54b1cb1f801948a8dbac6f167f485172de0eb3466`.
- Canonical producer workflow run: `41384504946`; artifact: `13115245005`.
- Candidate manifest remains `0.3.1`; the intended release is `0.4.0`, with
  changeset versioning deliberately not performed in this validation.

The complete 70-asset byte inventory is retained in
[release-a-candidate-receipt.json](./release-a-candidate-receipt.json). Both actual
importer-relative observations are retained in
[release-a-candidate-observations.json](./release-a-candidate-observations.json).
The linked process resolved the frozen extracted package. The npm-installed
process resolved an installed copy supplied by a transitive tarball override,
without a direct parser dependency in the tutorial fixture. Both matched every
asset hash, completed the first real lint before a queued microtask, and reported
`candidate:hello` from a nested Lit node. The installed fixture was removed by test
teardown after its successful verification; its recorded path is evidence, not a
persistent installed environment.

Final outcomes:

- Uncached consumer build and full check passed, including type checks, lint,
  API reports, formatting, dependency checks and regenerated documentation drift.
- Configured `test:candidate`: all 176 plugin tests across 25 files and all 3
  umbrella tests passed. This includes the linked probe, the installed probe and
  all three packaged tutorial cases.
- A focused five-test repeat with `--disableConsoleIntercept` exposed both cold
  receipts to the supervising model; all passed. The repeat was for observable
  receipt output because the agent reporter suppresses passing console output.
- Both documentation-drift harness cases passed.

All commands used `pnpm_config_verify_deps_before_run=false` after restoring local
link metadata, with `SH_AST_CANDIDATE_RECEIPT` set to the frozen receipt for the
candidate gate. Full logs and frozen tarball/package remain under
`scratch/release-a-candidate/` (`build.log`, `check.log`, `candidate-gate.log`,
`receipts-visible.log`, `docs-regressions.log`, and `provenance.json`). No local
path overrides were committed.

The registry integration prerequisite above remains: `^0.4.0` has not been
published, and the lockfile still describes the previous parser. Correctness
validation passed for these exact bytes, but performance acceptance superseded this candidate; ordinary frozen registry
installation, consumer merge and release require the real published artifact and
lockfile refresh. Nothing was published or merged. The isolated branch is prepared for draft review only.

## Explicit fixer acceptance coverage

The final acceptance audit strengthened the real `Linter.verifyAndFix` fixture to
include emoji, CJK and decomposed combining text (`e\u0301`) before the replacement,
with CRLF after it. `Linter.verify` independently asserts the offered fix is exactly
`{ range: [17, 23], text: "fixed" }`; `verifyAndFix` then asserts the complete output
preserves every surrounding code unit, quotes and CRLF. This is the existing
fixer case with stronger assertions, so the suite remains 176 plugin tests. The
six focused faithful-language tests pass without runtime changes.

## Parse-time snapshot correction

Performance review identified repeated whole-subtree work in projection: each real
node triggered separate live Pos and End operations, including full validation,
serialization and decoding of every descendant. The d1531f1 / 74011070 candidate
above retains its correctness evidence but is superseded for final acceptance.
The old receipt and observed cold processes remain recorded; they do not validate
the snapshot correction. A new producer artifact and both consumer receipt paths
must be validated before the updated candidate is accepted.

Before changing the adapter, a deterministic cold nested-lint test observed one
`parse`, 79 `pos`, and 79 `end` operations through the actual WASM export. It failed
its required one `parse-with-positions` / zero live-bounds outcome while still
confirming synchronous completion and the innermost source-node report. Three
projection tests also failed first: missing snapshot did not throw, absent node
observations did not throw, and the supplied lookup was called zero rather than
seven times. Logs remain in `scratch/release-a-candidate/snapshot-*-before*`.

The adapter now takes the original parse's File and PositionSnapshot together,
looks up each real node once, and never repairs missing observations with live
operations. Auxiliary view spans and source-coordinate conversion stay consumer
responsibilities. A later raw edit does not change the immutable original
observations or the already-built source view; public nodePos/nodeEnd keep their
separate current-tree contract. New candidate validation is pending.

The preliminary snapshot package (`76c907faa9439ed30cbd478d727bbe699ac6052758f88ac94ec34db54e879f9d`)
passes the consumer build, 30 focused tests, and the full configured candidate gate:
180 plugin tests across 26 files plus 3 umbrella tests. The real cold probe now
emits exactly `operations: ["parse-with-positions"]`, remains synchronous, and
reports the innermost `snapshot:target` node. The three missing/lookup unit tests
also pass. Package lint passes and API documentation was regenerated. Evidence
is under `scratch/snapshot-preliminary/`; its source labels are later observations,
and its locally built WASM is provisional. This establishes the correction for
benchmarking, not final canonical artifact acceptance.
