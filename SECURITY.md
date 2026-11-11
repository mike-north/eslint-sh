# Security policy

## Supported versions

Security fixes are made to the latest `0.x` minor release of `eslint-sh` and
`@eslint-sh/eslint-plugin`. Older minor releases do not receive fixes; please upgrade to the
latest release.

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub private vulnerability
reporting: open the repository's **Security** tab and choose **Report a
vulnerability**. Do not open a public issue or pull request for a suspected
vulnerability.

Include the `eslint-sh` or `@eslint-sh/eslint-plugin` version, the Node.js and ESLint
versions, a minimal script and ESLint config that reproduce the problem, and what you
observed.

## What counts as a security issue

eslint-sh reads and lints shell source text; it never executes it. We treat these as security
issues:

- A script that crashes or hangs ESLint, or makes linting consume unbounded CPU time or
  memory.
- A script that makes linting run code or start a process, rather than only reading the
  script as text.
- An autofix that changes what a script does beyond what its diagnostic describes.
- A rule that misses or misreports a construct it documents as detecting, in a way that could
  mislead a security review.

A clean lint is not evidence that a script is harmless, and a construct a rule's documentation
says it does not cover is not a vulnerability; see
[Linting code you don't control](packages/eslint-plugin/docs/untrusted-code.md). Ordinary
false positives and false negatives are regular bugs; please file them as public issues.

Parser bugs belong to [sh-ast](https://github.com/mike-north/sh-ast), and bugs in word and
command resolution belong to [sh-analysis](https://github.com/mike-north/sh-analysis). Report
a suspected vulnerability in either to that project, and tell us too if eslint-sh is affected.

## What to expect

This is a volunteer-maintained project. We will acknowledge a report, assess it,
and keep you informed of progress. We will credit reporters in the release notes
unless you prefer otherwise. Please allow us a reasonable period to publish a fix
before disclosing details publicly.
