/* eslint-disable @api-extractor-tools/package-documentation -- this file is the barrel of the
   `./syntax` entry point (package.json `exports`); the rule only recognizes the root barrel. */
/**
 * The faithful shell syntax surface (`eslint-sh/syntax`): `@eslint-sh/eslint-plugin/syntax`,
 * re-exported unchanged. It is the complete public surface of `sh-ast`'s root entry point, taken
 * from the same `sh-ast` instance the plugin's language parses with, so a project that installs
 * only `eslint-sh` can edit or analyze faithful syntax without installing `sh-ast` itself.
 *
 * It tracks the plugin's pinned `sh-ast` minor, so an `sh-ast` 0.x minor bump is a minor release
 * of this package.
 *
 * @packageDocumentation
 */
export * from '@eslint-sh/eslint-plugin/syntax';
