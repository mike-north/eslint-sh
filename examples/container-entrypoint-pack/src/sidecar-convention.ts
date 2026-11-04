/**
 * A declaration convention whose declarations live in a sidecar file instead of the script.
 *
 * A container image usually has one entrypoint script and one list of the commands the image is
 * built to provide. `entrypoint.commands` is that list: one command name per line or several
 * separated by whitespace. A word that begins with `#` starts a comment that runs to the end of the
 * line; a `#` inside a word does not, so `nginx#x` is one name. The file
 * is read once, when the convention is created (while the ESLint config is loading), so linting
 * never touches the file system and an unreadable or malformed list fails the config, not a lint
 * run.
 *
 * The plugin's convention interface assumes a declaration is text inside the script: it asks for a
 * `range` into the script's source and offers a hook that edits the script. A sidecar declaration
 * has no such text, so:
 *
 * - every declaration is anchored on the script's first line, the nearest place a reader of the
 *   report will look; a report names the command in its message, so the shared anchor loses
 *   nothing;
 * - there is no `removeDeclaration` hook. A fix can only edit the script being linted, never the
 *   sidecar, so the stale-declaration reports carry no autofix, which the interface allows.
 *
 * The same list applies to every script a config entry matches, because the convention is not told
 * which file it is reading. Bind one convention per image directory.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { DeclarationConvention, DeclaredCommand } from '@eslint-sh/eslint-plugin';

/** Parses the sidecar text into command names, in file order. A name repeated stays repeated. */
export function parseCommandsList(text: string): string[] {
  const names: string[] = [];
  for (const line of text.split(/\r?\n/u)) {
    for (const word of line.split(/\s+/u)) {
      if (word.startsWith('#')) break;
      if (word !== '') names.push(word);
    }
  }
  return names;
}

/**
 * Creates a convention from the sidecar file at `path`, read now. A relative `path` resolves
 * against the working directory ESLint was started from, not against the config file, because
 * nothing tells this function where the config lives; build the path from `import.meta.url` in the
 * config to be independent of the working directory. A missing file throws, naming the path as
 * given, the absolute path tried and the working directory, so a typo or a different working
 * directory cannot silently turn every command into an undeclared one.
 */
export function sidecarCommands(path: string): DeclarationConvention {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (cause) {
    throw new Error(
      `Cannot read the commands sidecar file '${path}' (resolved to '${resolve(path)}'; ` +
        `relative paths resolve against the working directory '${process.cwd()}').`,
      { cause },
    );
  }
  const names = parseCommandsList(text);

  return {
    declaredCommands(sourceCode): DeclaredCommand[] {
      const firstNewline = sourceCode.text.indexOf('\n');
      const anchorEnd = firstNewline === -1 ? sourceCode.text.length : firstNewline;
      return names.map((name) => ({ name, range: [0, anchorEnd] }));
    },
  };
}
