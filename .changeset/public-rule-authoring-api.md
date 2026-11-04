---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add a public rule-authoring API. `defineShellRule({ meta, create })` builds a shell rule and always sets `meta.languages: ["sh/sh"]`, so ESLint refuses to run the rule on another language instead of letting it silently match nothing; in TypeScript, writing `meta.languages` yourself is a compile error. Its types are exported too: `ShellRule` (what it returns, and always declares `meta.languages: ["sh/sh"]`), `ShellRuleDefinition`, `ShellRuleMeta`, `ShellRuleContext` (with `context.sourceCode` typed `ShellSourceCode`) and `ShellRuleVisitor`. A rule pack no longer needs `@eslint/core` as a direct dependency or its own rule types. The built-in rules are built with the same helper; their behavior is unchanged.

`resolveDeclarationConvention(context)` and `DeclarationConventionBindingContext` are now public, so a rule of your own can read the bound declaration convention with the same precedence, validation and error messages as `sh/no-undeclared-commands` and `sh/no-unused-declarations`.

`createWrapperRule` now returns `ShellRule<[], 'unwrappedCommand'>` instead of `RuleDefinition`. The new type is a `RuleDefinition`, so existing code keeps compiling, and a pack's emitted declarations no longer need to name `@eslint/core`.

The custom-rule tutorial and the README now teach `defineShellRule`, including when a printed fix reflows code and a position-based text edit is the better choice, and a TypeScript rule. The declaration-conventions page shows a rule that reads the bound convention.
