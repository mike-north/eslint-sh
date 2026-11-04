---
'eslint-sh': patch
---

The README's GitHub Actions example now sets `permissions: contents: read`, so the lint job's token is read-only, and the text explains how to pin each action to a commit SHA.
