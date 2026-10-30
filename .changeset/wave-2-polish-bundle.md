---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Documentation polish: name the `eslint@^10` peer requirement explicitly in Installation, state
the `Sh<TypeName>Node` TypeScript-interface ↔ bare selector/`node.type`-name correspondence in
the selector cookbook, note that `languageOptions` is optional (defaults to `dialect: 'bash'`)
and reconcile the quickstart config with the custom-rule tutorial's config, document that an
unknown rule id in a disable directive is a lint-time error, and document (with an upstream
issue filed and linked) that the invalid-`language`-id error is thrown by ESLint core before
this plugin's own code runs. Also removes every unshipped `design/*.md` citation from JSDoc
comments that end up in the published `.d.ts` files. Repoints the two dialect-enforcement
caveat links in the README from the now-merged `sh-ast` pull request to the durable `sh-ast`
README section it introduced.
