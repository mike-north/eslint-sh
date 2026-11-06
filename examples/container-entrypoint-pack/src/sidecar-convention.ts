/**
 * Declaration conventions whose declarations live in a sidecar file instead of the script.
 *
 * A container image usually has one entrypoint script and one list of the commands the image is
 * built to provide. `entrypoint.commands` is that list: one command name per line or several
 * separated by whitespace. A word that begins with `#` starts a comment that runs to the end of the
 * line; a `#` inside a word does not, so `nginx#x` is one name.
 *
 * Each declaration is a file declaration (`kind: 'file'`) naming the sidecar, shown relative to
 * ESLint's working directory, and the line that declares it. A stale one is reported with a message
 * that names that file and line, at the start of the script, and has no autofix: a fix can only
 * edit the script being linted, never the sidecar.
 *
 * There are two ways to find the sidecar:
 *
 * - `sidecarCommands(path)` reads one file when the config loads, for every script a config entry
 *   matches. Its parsed list is kept as a plain data property, so ESLint's `--cache` sees a change
 *   to the file on the next run.
 * - `scriptSidecarCommands()` reads each script's own sidecar (`entrypoint.sh` →
 *   `entrypoint.commands`, next to it) while linting, so one config entry covers every image. ESLint's
 *   `--cache` does not see that read: after editing only a sidecar, delete the cache file (the one
 *   `--cache-location` names, or `.eslintcache`).
 */
import { readFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import type {
  DeclarationConvention,
  FileDeclaredCommand,
  LintedFile,
} from '@eslint-sh/eslint-plugin';

/** One name in a sidecar, with the 1-based line that declares it. @public */
export interface SidecarEntry {
  readonly name: string;
  readonly line: number;
}

/** Parses the sidecar text into names and their lines, in file order. A repeated name stays repeated. @public */
export function parseCommandsEntries(text: string): SidecarEntry[] {
  const entries: SidecarEntry[] = [];
  text.split(/\r?\n/u).forEach((content, index) => {
    for (const word of content.split(/\s+/u)) {
      if (word.startsWith('#')) break;
      if (word !== '') entries.push({ name: word, line: index + 1 });
    }
  });
  return entries;
}

/** The file declarations for `entries` read from the sidecar at `absolutePath`, as `file` shows it. */
function declarationsFor(
  entries: readonly SidecarEntry[],
  absolutePath: string,
  file: LintedFile,
): FileDeclaredCommand[] {
  const shown = relative(file.cwd, absolutePath);
  return entries.map(({ name, line }) => ({ kind: 'file', name, path: shown, line }));
}

/** Parses the sidecar text into command names, in file order. A name repeated stays repeated. @public */
export function parseCommandsList(text: string): string[] {
  return parseCommandsEntries(text).map(({ name }) => name);
}

/** A convention over one sidecar file, read when it was created. @public */
export interface SidecarFileConvention extends DeclarationConvention {
  /**
   * The file it read and what it declares. Plain data, not a closure, so it is part of the config
   * ESLint's `--cache` hashes: an edited sidecar invalidates the cache on the next run.
   */
  readonly sidecar: { readonly path: string; readonly entries: readonly SidecarEntry[] };
}

/**
 * Creates a convention from the sidecar file at `path`, read now. A relative `path` resolves
 * against the working directory ESLint was started from, not against the config file, because
 * nothing tells this function where the config lives; build the path from `import.meta.url` in the
 * config to be independent of the working directory. A missing file throws, naming the path as
 * given, the absolute path tried and the working directory, so a typo or a different working
 * directory cannot silently turn every command into an undeclared one.
 * @public
 */
export function sidecarCommands(path: string): SidecarFileConvention {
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
  const absolutePath = resolve(path);
  const entries = parseCommandsEntries(text);

  return {
    sidecar: { path: absolutePath, entries },
    declaredCommands: (_sourceCode, file) => declarationsFor(entries, absolutePath, file),
  };
}

/** `entrypoint.sh` → `entrypoint.commands`, in the same directory. @public */
export function sidecarPathFor(script: string): string {
  return join(dirname(script), `${basename(script, extname(script))}.commands`);
}

/**
 * Creates a convention that reads the linted script's own sidecar, `sidecarPathFor` its file on
 * disk, each time a rule asks. A script with no sidecar declares nothing, so every command it runs
 * is reported as undeclared. The read happens while linting, which ESLint's `--cache` does not
 * see.
 * @public
 */
export function scriptSidecarCommands(): DeclarationConvention {
  return {
    declaredCommands(_sourceCode, file) {
      const path = sidecarPathFor(file.physicalFilename);
      let text: string;
      try {
        text = readFileSync(path, 'utf8');
      } catch {
        return [];
      }
      return declarationsFor(parseCommandsEntries(text), path, file);
    },
  };
}
