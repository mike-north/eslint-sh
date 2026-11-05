/**
 * The non-shell file guard reads the extension of the last path segment only,
 * and a leading dot alone is not an extension. So a dotfile whose whole name
 * happens to spell a guarded extension (`.json`, `.md`, `.yml`) is an
 * extensionless file and goes through the normal shell parse, whether it sits
 * at the root, under a directory whose own name contains a dot, or under a
 * Windows-style path.
 *
 * @see ../src/language/non-shell-file-guard.ts — scope boundaries in the module doc
 * @see https://github.com/mike-north/eslint-sh/issues/103
 * @see https://eslint.org/docs/latest/extend/languages#the-parse-method
 */
import { describe, expect, it } from 'vitest';
import { ShellLanguage } from '../src/language/shell-language.js';

/** Parses `body` as the file at `path` the way ESLint calls `ShellLanguage.parse`. */
function parse(path: string, body: string) {
  return new ShellLanguage().parse(
    { path, physicalPath: path, body, bom: false },
    { languageOptions: { dialect: 'bash' } },
  );
}

describe('a dotfile named like a guarded extension is parsed as shell', () => {
  it.each(['.json', '.md', 'config/.yml', 'a.dir/.json', 'C:\\repo\\.json', '/abs/x.d/.ts'])(
    '%s',
    (path) => {
      expect(parse(path, 'echo ok\n').ok).toBe(true);
    },
  );
});
