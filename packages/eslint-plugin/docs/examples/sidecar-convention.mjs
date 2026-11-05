/**
 * A declaration convention whose declarations live beside each script:
 * `deploy.sh` declares its commands in `deploy.commands`, one name per line.
 * It reads the sidecar while linting. From `../declaration-conventions.md`,
 * and run in CI.
 */
import { readFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative } from 'node:path';

/** `deploy.sh` → `deploy.commands`, next to the script on disk. */
export function sidecarPathFor(script) {
  return join(dirname(script), `${basename(script, extname(script))}.commands`);
}

/** One file declaration per non-blank, non-`#` line of `text`. */
export function parseSidecar(text, shownPath) {
  return text.split(/\r?\n/u).flatMap((line, index) => {
    const name = line.trim();
    if (name === '' || name.startsWith('#')) return [];
    return [{ kind: 'file', name, path: shownPath, line: index + 1 }];
  });
}

/** Reads the linted script's own sidecar each time it is asked. */
const sidecarCommands = {
  declaredCommands(sourceCode, file) {
    const path = sidecarPathFor(file.physicalFilename);
    let text;
    try {
      text = readFileSync(path, 'utf8');
    } catch {
      return []; // No sidecar: the script declares nothing.
    }
    return parseSidecar(text, relative(file.cwd, path));
  },
};

export default sidecarCommands;
