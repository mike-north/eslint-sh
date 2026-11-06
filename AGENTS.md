# Project responsibility rules

Read [the engineering agreement](ENG_TEAM_INSTRUCTIONS.md) and
[the architecture](design/ARCHITECTURE.md#faithful-parser-boundary) before
implementing or reviewing work. The user clarified these ownership rules on
2026-11-05; they govern new work even where existing imports still reflect the
earlier `sh-ast/analyze` packaging.

## Keep the layers separate

| Layer                                                            | Responsibility                                                                                                                                                                                     |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Underlying Go syntax library (`mvdan/sh` or our maintained fork) | Grammar, dialects, syntax records/positions, valid and invalid input handling, parser behavior, syntax traversal semantics, and printer behavior                                                   |
| `sh-ast`                                                         | Faithful typed access to that selected Go implementation through WASM, genuinely synchronous first use, lossless transport, restrained error adaptation, and explicit binding resource constraints |
| Independent analysis middle layer                                | Word resolution, command inventory/context, wrapper resolution, interpreter-invocation observations, and explicit uncertainty over faithful syntax                                                 |
| This ESLint integration                                          | ESLint nodes/visitors, UTF-16 source projection, diagnostics, lint policy, rule-specific composition, and fixes                                                                                    |

Analysis consumes public `sh-ast` APIs. ESLint consumes syntax and analysis.
The binding must not depend on either consumer. The selected analysis home is
the independent private repository `mike-north/sh-analysis`, with npm package
name `sh-analysis`. Current `sh-ast/analyze` consumers are to be updated when
that code is extracted; do not treat the existing subpath as authority to
expand the binding's scope.

## Route fixes to their owner

- A parser rejecting valid input, accepting invalid input, changing syntax
  meaning, or printing the wrong shell program belongs in the Go layer. Any
  changes to the underlying Go library require a maintained fork. Commit fixes
  there and depend on an immutable revision containing them; build the binding's
  WASM and schema from that same source without waiting for upstream merge.
  Binding-specific shim code remains in `sh-ast`.
- Maintaining the fork includes observing and incorporating upstream changes and
  retiring deltas absorbed upstream. Return to an upstream dependency when it
  contains the required behavior. No update schedule is selected by these rules.
- Reusable command/word interpretation belongs in the independent analysis
  layer. Do not request a changed parser tree or add a second shell grammar in
  `sh-ast` to make an ESLint rule easier to implement.
- ESLint projections, rule decisions, diagnostics, and fixes belong here. Keep
  caller policy distinct from reusable analysis observations and uncertainty.
- There are no users of the TypeScript library to preserve compatibility for.
  Make necessary hard breaks and update consumers directly; do not require
  compatibility aliases, migration layers, or historical test output.

## Review expectations

Each PR must identify the owning layer of its behavior changes. Reviewers should
flag misplaced responsibilities even when the rule tests pass. An existing API,
issue criterion, or test does not override the accepted boundary; surface that
conflict rather than rewriting design intent to justify implementation.

Write tests before software changes, deriving expectations from the intended
outcome and the appropriate independent oracle. Test syntax against the exact
selected Go implementation, fork corrections against independent correctness
evidence, analysis against its stated meaning/uncertainty, and ESLint against
its diagnostics and fixes. Verify real locally built dependency candidates and
their resolved identities when integrating cross-project changes.

Document durable meaning, responsibilities, boundaries, and invariants in code
comments; put task progress in work records. Preserve synchronous cold parsing
through the whole ESLint call path.
