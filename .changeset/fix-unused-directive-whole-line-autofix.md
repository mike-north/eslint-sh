---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Fix `eslint --fix` leaving a stray whitespace-only line when it removes a disable-directive
comment that occupies an entire line by itself (e.g. a `# eslint-disable-next-line ...`
comment on its own line, with nothing else before or after it). The comment's line is now
removed entirely instead of collapsing to a line containing a single leftover space.
