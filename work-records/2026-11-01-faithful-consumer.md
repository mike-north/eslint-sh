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
