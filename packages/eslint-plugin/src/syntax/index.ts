/* eslint-disable @api-extractor-tools/package-documentation -- this file is the barrel of the
   `./syntax` entry point (package.json `exports`); the rule only recognizes the root barrel. */
/**
 * The faithful shell syntax surface (`@eslint-sh/eslint-plugin/syntax`): the complete public
 * surface of `sh-ast`'s root entry point, re-exported unchanged from the very `sh-ast` instance
 * this plugin's language parses with.
 *
 * Use it when a custom rule edits or analyzes the parser's own records rather than the plugin's
 * lint view: `walk`, `parseSync`, `printSync` and `PrintOptions`, the record types (`Node`,
 * `Word`, `CallExpr`, `SyntaxPos`, `GoString`, …), and the operator and language constants.
 * Importing them from here, instead of installing `sh-ast` separately, means a rule always gets
 * the same `sh-ast` version and module instance as the language that produced its syntax. Under
 * 0.x a different `sh-ast` minor is a breaking change, and records from one copy are not
 * guaranteed to be accepted by another.
 *
 * This entry point tracks the plugin's pinned `sh-ast` minor, so an `sh-ast` 0.x minor bump is a
 * minor release of this plugin. It never wraps or renames anything: every name has `sh-ast`'s
 * own contract. Rules analyze lint-view words through `context.sourceCode.resolveWord(word)`,
 * which supplies the word's grammar context. Raw syntax analysis lives in
 * `@eslint-sh/eslint-plugin/syntax/analyze`, separate from the lint view.
 *
 * The low-level `printSync` keeps upstream behavior, including changes to literal vertical tabs
 * and form feeds. It does not apply the high-level content refusal used by `format` and
 * `ShellSourceCode.getPrintedReplacement`; callers printing directly must account for that loss.
 *
 * @packageDocumentation
 */
export * from 'sh-ast';
