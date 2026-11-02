# Faithful syntax consumer migration

Current registry acceptance is recorded in
[the published 0.4.0 validation](./2026-11-02-registry-release-a.md): actual frozen
installation, normal gates, and 180 plugin / 3 umbrella exact-artifact tests pass.
The final canonical snapshot validation below (producer `6e29227`, tarball
`2b5d30fc`) remains the prepublication evidence. Earlier `d1531f1` / `74011070`
receipts and provisional snapshot measurements remain superseded historical evidence.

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

## Original integration prerequisite (subsequently satisfied)

The prerequisite described here was satisfied by the registry validation linked
above. The following paragraph records the unpublished candidate state.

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

## Preliminary independent performance comparison (superseded for final artifact)

The independent reviewer froze consumer `2a0f260ddfc632949d9f186678ada35ceca0d1cc`
and preliminary parser tarball `76c907faa9439ed30cbd478d727bbe699ac6052758f88ac94ec34db54e879f9d`
for an unchanged ten-fixture harness. Each fixture ran in three fresh processes,
with one cold and three warm real lints per process, on Node 24.14.0, ESLint 10.7.0
and Apple M5 Max. Baseline measurements were retained unchanged. Timing excludes
imports; raw evidence retains import time. Every expected node count and nested
marker was preserved across 120 lints.

| Fixture                        | Older baseline warm median | Before correction warm median | Snapshot warm median | Snapshot cold median |
| ------------------------------ | -------------------------: | ----------------------------: | -------------------: | -------------------: |
| Representative 500-line source |                   22.24 ms |                      790.3 ms |             77.18 ms |            129.04 ms |
| 64 nested blocks               |                    4.70 ms |                      763.3 ms |             32.23 ms |             70.80 ms |

Every instrumented fixture performed one `parse-with-positions` operation and zero
`pos`/`end` operations. The two headline request payloads were the original 13,120
and 2,146 source bytes, rather than repeated subtree JSON totaling 15–16 MB. The
snapshot still costs more than the old parser baseline: approximately 3.5x and
6.9x warm latency for these cases. These are observed differences, not a new
acceptance threshold, baseline-parity claim or universal linear-time guarantee.
The specific repeated-subtree transport defect is corrected; source path handling
and upstream position methods can still contribute work.

Independent review found no further blocker in the targeted snapshot correction.
Canonical artifact receipt verification remains separate from this provisional
performance run. The producer retains the complete report and unchanged harness
under `scratch/performance-review/SNAPSHOT-RETEST.md`, with
`snapshot-timings.jsonl`, `snapshot-transport.jsonl`, `snapshot-summary.json` and
`rerun-snapshot.py` for reproduction.

## Optional review suggestion deferred

Copilot review `5731951842` includes one optional performance suggestion in
[discussion_r4438797210](https://github.com/mike-north/eslint-sh/pull/104#discussion_r4438797210):
compute a code point's UTF-8 width arithmetically instead of allocating a temporary
Uint8Array through TextEncoder for every character in SourceCoordinates. This is
not a correctness defect. The supervisor limited this correction to eliminating
repeated whole-subtree bridge operations, so the coordinate-allocation suggestion
is explicitly deferred together with the measured residual baseline overhead.
No runtime change is included for that suggestion.

## Final canonical snapshot validation

The corrected consumer runtime is `2a0f260ddfc632949d9f186678ada35ceca0d1cc`;
subsequent consumer changes strengthen cold-process evidence and documentation.
The exact final parser identity is:

- Clean producer source: `6e29227f20aa4d6fa26205bd95a134fd198b4948`.
- Empty source diff SHA-256:
  `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`; no untracked source.
- Tarball SHA-256: `2b5d30fcf4ea5790fd759eb879f923bf02007cf864e42246a4290614ff920009`.
- WASM SHA-256: `a9603b3c9d939e2bca2b093cd7bdbd7ee77fa55a5e882c56db275a7ecb943e4c`.
- Canonical workflow run `41387546090`, artifact `13116495391`, ZIP SHA-256
  `b0def4acfbd561c63927c50582f6583c52d66ff965b1b2c22917688040b07b34`.
- Candidate manifest remains 0.3.1 because release versioning was not performed;
  the intended published dependency remains ^0.4.0.

Complete provenance, the 74-asset inventory, and both actual cold-process receipts
are committed in [provenance](./release-a-snapshot-candidate-provenance.json),
[receipt](./release-a-snapshot-candidate-receipt.json), and
[observations](./release-a-snapshot-candidate-observations.json). The previous
receipt files remain unchanged as superseded evidence.

Both the linked package and fresh npm-installed transitive tarball override match
every asset hash from the plugin's actual importer. Both cold real lints finish
before a queued microtask, emit the nested `candidate:hello` report, and observe
exactly one `parse-with-positions` operation with zero live `pos`/`end` calls.
The shared WASM observer records actual operation names without replacing parser
behavior. The two receipt assertions failed first when operation observations
were absent, then passed after adding that observation to the cold probe.
The separate 12-level nested-lint regression also remains green.

The final build and full uncached check pass, including API/docs drift, lint,
formatting and dependency checks. The configured candidate gate passes all 180
plugin tests across 26 files plus all 3 umbrella tests, and both documentation-
drift harness cases pass. Six focused cold/installed/nested tests additionally
expose the final receipt JSON in the supervising model's output. The temporary
installed fixture is removed only after verification. Full logs and frozen bytes
remain under `scratch/snapshot-release-a-candidate/`.

The independent reviewer also reran all ten fixtures against these exact final
bytes: 120 real lints preserved node/marker counts, and ten operation probes
observed one parse-with-positions call each. Final warm/cold medians are
81.39/129.67 ms for the representative 500-line fixture and 32.59/72.20 ms for
64 nested blocks. Retained older baseline warm medians are 22.24 and 4.70 ms,
so residual overhead remains approximately 3.7x and 6.9x. The final producer report
is `design/validation/performance/FINAL-CANONICAL-RETEST.md`, with raw observations
alongside it. This supports the specific repeated-subtree correction, not a
baseline-parity or universal-linear-time claim.

Copilot's optional coordinate-allocation suggestion was acknowledged in reply
`4438875781` and remains explicitly deferred; it caused no runtime change. The
consumer PR stays draft. The ^0.4.0 manifest / old ^0.3.0 lockfile prerequisite
remains unresolved until the real producer publication. Candidate acceptance does
not imply an ordinary frozen registry install or permission to merge/release.
