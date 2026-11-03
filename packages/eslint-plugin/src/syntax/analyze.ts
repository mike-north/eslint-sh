/* eslint-disable @api-extractor-tools/package-documentation -- this file is the barrel of the
   `./syntax/analyze` entry point (package.json `exports`); the rule only recognizes the root barrel. */
/**
 * The faithful shell analysis surface (`@eslint-sh/eslint-plugin/syntax/analyze`): the complete
 * public surface of `sh-ast/analyze`, re-exported unchanged from the very `sh-ast` instance this
 * plugin's language parses with.
 *
 * It provides `enumerateCommands`, `resolveArgv0`, `DEFAULT_TRANSPARENT_WRAPPERS`, `WrapperSpec`
 * and the raw `resolveWord(Node)`, all of which operate on the faithful records from
 * `@eslint-sh/eslint-plugin/syntax`. The plugin root's `resolveWord` takes a lint-view
 * `ShellNode` instead; the two share a name but not an input contract, so this subpath is kept
 * separate from the root.
 *
 * Like `@eslint-sh/eslint-plugin/syntax`, it tracks the plugin's pinned `sh-ast` minor and never
 * wraps or renames anything.
 *
 * @packageDocumentation
 */
export * from 'sh-ast/analyze';
