/**
 * Issue #203, criterion 4: every public export of `@eslint-sh/eslint-plugin`
 * has an entry in the documentation that ships with the package, so a type
 * added to the entry point without a docs entry fails here instead of
 * reaching consumers undocumented.
 *
 * The exports are enumerated from the entry point with the TypeScript checker
 * (types and values alike), and "has an entry" means the name is in the
 * head of a bullet of the README's "Public API" section (the backticked names
 * before its em dash), the list that README keeps for the root entry point. The default export is the `plugin` entry. The
 * `/syntax` and `/syntax/analyze` subpaths re-export `sh-ast` wholesale and
 * document that as one rule, which `syntax-entry-points-docs.test.ts` covers.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { typeFixtureProgram } from './type-fixture.js';

const readme = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'README.md'),
  'utf8',
);

/** The README's "Public API" section: from its heading to the next top-level heading. */
function publicApiSection(): string {
  const start = readme.indexOf('\n## Public API');
  expect(start, 'README has a "Public API" section').toBeGreaterThan(-1);
  const end = readme.indexOf('\n## ', start + 1);
  return readme.slice(start, end === -1 ? undefined : end);
}

/** Every name the entry point exports, types and values, except `default`. */
function publicExportNames(): string[] {
  const program = typeFixtureProgram('public-entry.ts');
  const checker = program.getTypeChecker();
  const entry = program.getSourceFile(
    program.getRootFileNames().find((name) => name.endsWith('public-entry.ts')) ?? '',
  );
  const symbol = entry === undefined ? undefined : checker.getSymbolAtLocation(entry);
  if (symbol === undefined) throw new Error('public-entry.ts has no module symbol');
  return checker
    .getExportsOfModule(symbol)
    .map((exported) => exported.name)
    .sort();
}

/**
 * The names the "Public API" section gives an entry to: for each top-level bullet, the backticked
 * names in its head, the text before the first em dash (`- \`A\` / \`B\` — what they are`). A name
 * mentioned only in a bullet's description, or in another bullet's prose, is not an entry.
 */
function entryNames(section: string): Set<string> {
  const names = new Set<string>();
  for (const bullet of section.split(/\n(?=- )/u).filter((text) => text.startsWith('- '))) {
    const head = bullet.split(' — ')[0];
    for (const span of head.matchAll(/`([^`]+)`/gu)) {
      // Dotted string export names (Node’s module.exports) are one public name.
      for (const identifier of span[1].matchAll(/[A-Za-z_$][\w$]*(?:\.[\w$]+)*/gu))
        names.add(identifier[0]);
    }
  }
  return names;
}

describe('every public export is documented (issue #203, criterion 4)', () => {
  const entries = entryNames(publicApiSection());
  const names = publicExportNames();

  it('finds the exports it is meant to check', () => {
    // Hand-listed anchors: the checker enumeration must at least see a value, a type alias and an interface.
    expect(names).toEqual(
      expect.arrayContaining(['defineShellRule', 'WordResolution', 'ShellNode', 'ShellSourceCode']),
    );
  });

  it('documents the default export as the plugin', () => {
    expect(entries.has('plugin')).toBe(true);
  });

  it.each(names)('documents %s in the README "Public API" section', (name) => {
    expect(entries.has(name), `${name} has no entry (a bullet headed by its name)`).toBe(true);
  });
});
