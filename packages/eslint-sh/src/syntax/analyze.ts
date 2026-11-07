/* eslint-disable @api-extractor-tools/package-documentation -- this file is the barrel of the
   `./syntax/analyze` entry point (package.json `exports`); the rule only recognizes the root barrel. */
/**
 * The faithful shell analysis surface (`eslint-sh/syntax/analyze`):
 * `@eslint-sh/eslint-plugin/syntax/analyze`, re-exported unchanged. It is the complete public
 * surface of `sh-ast/analyze`, taken from the same `sh-ast` instance the plugin's language parses
 * with. Its `resolveWord` takes a faithful syntax record and retains upstream defaults.
 * Rules resolve lint-view words through `context.sourceCode.resolveWord(word)`, which supplies
 * grammar-position defaults.
 *
 * It tracks the plugin's pinned `sh-ast` minor, so an `sh-ast` 0.x minor bump is a minor release
 * of this package.
 *
 * @packageDocumentation
 */
export * from '@eslint-sh/eslint-plugin/syntax/analyze';
