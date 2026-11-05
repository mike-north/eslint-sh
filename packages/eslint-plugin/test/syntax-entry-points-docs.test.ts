/**
 * Documentation half of https://github.com/mike-north/eslint-sh/issues/111: the tutorial, the
 * shipped examples, both READMEs and the printed-fix fixture import faithful syntax through the
 * plugin/umbrella subpaths and never from `sh-ast` directly (criterion 6), and both READMEs state
 * how the subpaths are versioned against the pinned `sh-ast` minor (criterion 7).
 *
 * The README import fences are checked against the real modules, so a renamed or removed export
 * fails here rather than in a reader's project.
 *
 * @see ../docs/custom-rule-tutorial.md
 * @see ../README.md
 * @see ../../eslint-sh/README.md
 * @see https://nodejs.org/api/packages.html#subpath-exports
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as root from '../src/index.js';
import * as syntaxAnalyze from '../src/syntax/analyze.js';
import * as syntax from '../src/syntax/index.js';

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const pluginReadme = join(packageDir, 'README.md');
const umbrellaReadme = join(packageDir, '..', 'eslint-sh', 'README.md');
const tutorial = join(packageDir, 'docs', 'custom-rule-tutorial.md');
const examplesDir = join(packageDir, 'docs', 'examples');

const read = (path: string): string => readFileSync(path, 'utf8');

/** A static or dynamic import whose specifier is `sh-ast` or one of its subpaths. */
const DIRECT_SH_AST_IMPORT = /\bfrom\s+['"]sh-ast(?:\/[^'"]*)?['"]|\bimport\(\s*['"]sh-ast/;

/**
 * The module each documented specifier reaches. The umbrella's specifiers map to the plugin's
 * modules because the umbrella re-exports them unchanged (asserted in the umbrella's own tests).
 */
const MODULES: Readonly<Record<string, object>> = {
  '@eslint-sh/eslint-plugin': root,
  '@eslint-sh/eslint-plugin/syntax': syntax,
  '@eslint-sh/eslint-plugin/syntax/analyze': syntaxAnalyze,
  'eslint-sh': root,
  'eslint-sh/syntax': syntax,
  'eslint-sh/syntax/analyze': syntaxAnalyze,
};

/** Every `import { a, b } from 'spec'` in a markdown file's ```js fences. */
function namedImportsInJsFences(markdown: string): { specifier: string; names: string[] }[] {
  const fences = [...markdown.matchAll(/```js\n([\s\S]*?)```/g)].map((match) => match[1]);
  return fences.flatMap((fence) =>
    [...fence.matchAll(/import\s*\{([^}]*)\}\s*from\s*'([^']+)'/g)].map((match) => ({
      specifier: match[2],
      names: match[1]
        .split(',')
        .map((name) => name.trim())
        .filter(Boolean),
    })),
  );
}

describe('criterion 6: docs import faithful syntax through the subpaths, never sh-ast', () => {
  const documents = [
    pluginReadme,
    umbrellaReadme,
    tutorial,
    ...readdirSync(examplesDir).map((name) => join(examplesDir, name)),
  ];

  it.each(documents)('%s has no direct sh-ast import', (path) => {
    expect(read(path)).not.toMatch(DIRECT_SH_AST_IMPORT);
  });

  it('the plugin README and the tutorial show the plugin subpaths', () => {
    for (const path of [pluginReadme, tutorial]) {
      const text = read(path);
      expect(text).toContain('@eslint-sh/eslint-plugin/syntax');
      expect(text).toContain('@eslint-sh/eslint-plugin/syntax/analyze');
    }
  });

  it('the umbrella README shows the umbrella subpaths', () => {
    const text = read(umbrellaReadme);
    expect(text).toContain("from 'eslint-sh/syntax'");
    expect(text).toContain("from 'eslint-sh/syntax/analyze'");
    expect(text).toContain("import { defineShellRule, resolveWord } from 'eslint-sh'");
  });

  it.each([pluginReadme, umbrellaReadme])(
    "every name %s imports in a js fence is a real export of that specifier's module",
    (path) => {
      // Only this project's specifiers; fences also import third-party modules such as eslint.
      const imports = namedImportsInJsFences(read(path)).filter(
        ({ specifier }) => specifier in MODULES,
      );
      expect(imports.map(({ specifier }) => specifier)).toEqual(
        expect.arrayContaining([expect.stringMatching(/\/syntax\/analyze$/)]),
      );
      for (const { specifier, names } of imports) {
        const module = MODULES[specifier];
        for (const name of names) {
          expect(module, `${specifier} has no export ${name}`).toHaveProperty(name);
        }
      }
    },
  );

  it('the printed-fix fixture imports the syntax subpath instead of taking an injected parser', () => {
    const fixture = read(join(packageDir, 'test', 'fixtures', 'printed-fix-rule.ts'));
    // Issue #110: the fixture needs only sh-ast types; the helpers do the copying and printing.
    expect(fixture).toContain("import type { Node } from '@eslint-sh/eslint-plugin/syntax';");
    expect(fixture).not.toMatch(DIRECT_SH_AST_IMPORT);
    expect(fixture).not.toMatch(/createPrintedFixRule\(\s*syntax/);
  });
});

describe('criterion 7: both READMEs state how the subpaths are versioned', () => {
  const manifest = JSON.parse(read(join(packageDir, 'package.json'))) as {
    dependencies: Record<string, string>;
  };

  it.each([pluginReadme, umbrellaReadme])(
    '%s names the pinned sh-ast range from package.json and the minor-bump policy',
    (path) => {
      const text = read(path).replace(/\s+/g, ' ');
      expect(text).toContain('track');
      expect(text).toContain(`currently \`sh-ast@${manifest.dependencies['sh-ast'] ?? ''}\``);
      expect(text).toMatch(/an `sh-ast` 0\.x minor bump is a minor bump of this (plugin|package)/);
      expect(text).toContain('changelog entry names the new `sh-ast` version');
    },
  );
});
