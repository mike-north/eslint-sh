/**
 * Issue #203, criterion 4: every public export of `@eslint-sh/eslint-plugin`
 * has an entry in the documentation that ships with the package, so a type
 * added to the entry point without a docs entry fails here instead of
 * reaching consumers undocumented.
 *
 * The exports are enumerated from the entry point with the TypeScript checker
 * (types and values alike), and "has an entry" means the name appears in
 * backticks in the README's "Public API" section, the list that README keeps
 * for the root entry point. The default export is the `plugin` entry. The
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

/** Whether `name` appears as a whole word inside a backtick span of `markdown`. */
function mentionedInCode(markdown: string, name: string): boolean {
  const word = new RegExp(`(?<![\\w$])${name}(?![\\w$])`, 'u');
  return [...markdown.matchAll(/`([^`]+)`/gu)].some((span) => word.test(span[1]));
}

describe('every public export is documented (issue #203, criterion 4)', () => {
  const documentation = publicApiSection();
  const names = publicExportNames();

  it('finds the exports it is meant to check', () => {
    // Hand-listed anchors: the checker enumeration must at least see a value, a type alias and an interface.
    expect(names).toEqual(
      expect.arrayContaining(['defineShellRule', 'WordResolution', 'ShellNode', 'ShellSourceCode']),
    );
  });

  it('documents the default export as the plugin', () => {
    expect(mentionedInCode(documentation, 'plugin')).toBe(true);
  });

  it.each(names)('documents %s in the README "Public API" section', (name) => {
    expect(mentionedInCode(documentation, name), `${name} has no README entry`).toBe(true);
  });
});
