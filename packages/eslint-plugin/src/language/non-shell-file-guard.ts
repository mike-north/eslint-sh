/**
 * Recognizes files that are certainly not shell scripts but reached
 * `ShellLanguage.parse` anyway, and explains why.
 *
 * `sh.configs.recommended` deliberately carries no `files` key: the user's own
 * globs decide which paths are shell. A config entry that selects
 * `language: 'sh/sh'` without `files` (most often the preset dropped bare into
 * the config array) applies to every file some other entry matches,
 * including ESLint's default JavaScript globs. Without this guard each such
 * file gets an upstream shell syntax error that says nothing about the
 * misconfiguration. Here this plugin's own code is running, so it can name
 * the real cause instead.
 *
 * Scope boundaries:
 *
 * - Detection is by file extension only, against a fixed list of common
 *   non-shell source types. Content is never sniffed: an extensionless file,
 *   a shell extension, or any extension not on the list goes through the
 *   normal shell parse.
 * - Matching is exact and case-sensitive, the same way ESLint's own `files`
 *   globs match extensions.
 * - The guard is not configurable.
 */
import type { FileError } from '@eslint/core';

/**
 * Known non-shell source extensions, each mapped to the human name used in
 * the diagnostic. Lookup is by the exact extension, leading dot included.
 */
const NON_SHELL_FILE_TYPES: ReadonlyMap<string, string> = new Map([
  ['.js', 'JavaScript'],
  ['.mjs', 'JavaScript'],
  ['.cjs', 'JavaScript'],
  ['.jsx', 'JavaScript (JSX)'],
  ['.ts', 'TypeScript'],
  ['.mts', 'TypeScript'],
  ['.cts', 'TypeScript'],
  ['.tsx', 'TypeScript (TSX)'],
  ['.json', 'JSON'],
  ['.jsonc', 'JSONC'],
  ['.json5', 'JSON5'],
  ['.md', 'Markdown'],
  ['.css', 'CSS'],
  ['.html', 'HTML'],
  ['.vue', 'Vue'],
  ['.svelte', 'Svelte'],
  ['.yml', 'YAML'],
  ['.yaml', 'YAML'],
]);

/**
 * The extension of the last path segment, leading dot included, or `''`
 * when there is none. A leading dot alone (a dotfile such as `.bashrc`) is
 * not an extension. Both `/` and `\` separate segments so Windows paths
 * resolve the same way.
 */
function extensionOf(filePath: string): string {
  const baseName = filePath.slice(
    Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\')) + 1,
  );
  const dot = baseName.lastIndexOf('.');
  return dot > 0 ? baseName.slice(dot) : '';
}

/**
 * Returns the diagnostic for a file whose extension marks it as a known
 * non-shell source type, or `undefined` when the file should be parsed as
 * shell. The diagnostic names the file type, says the file is being linted
 * as shell, and shows the fix as a one-line config entry. It sits at line 1,
 * column 1, since it describes the whole file rather than any position in
 * it.
 *
 * @internal
 */
export function nonShellFileError(filePath: string): FileError | undefined {
  const extension = extensionOf(filePath);
  const fileType = NON_SHELL_FILE_TYPES.get(extension);
  if (fileType === undefined) {
    return undefined;
  }
  return {
    message:
      `This ${fileType} file (${extension}) is being linted as shell: a config entry selects ` +
      `language 'sh/sh' (for example sh.configs.recommended) without a files list. ` +
      `Wrap the preset in an entry with files, e.g. { files: ['**/*.sh'], extends: [sh.configs.recommended] }`,
    line: 1,
    column: 1,
  };
}
