/**
 * Coverage for https://github.com/mike-north/eslint-sh/issues/96, criterion 5:
 * `docs/declaration-conventions.md` explains the interface, shows
 * `commentPragma`, and includes a short example custom convention that is
 * executed in CI, the way the custom-rule tutorial's example is.
 *
 * The example is the shipped file `docs/examples/dep-line-convention.mjs`.
 * This suite asserts the page's `mjs` fence is byte-for-byte that file, then
 * imports the real file and runs it through a real ESLint `Linter`, bound in
 * `settings.sh.declarationConvention`, so the page cannot drift from working
 * code. Expected ranges are counted by hand from each fixture.
 *
 * Issue #189, criterion 2: the page's "Reading the convention in your own
 * rule" section shows a third consumer built on the public
 * `resolveDeclarationConvention`; its shipped file
 * `docs/examples/sorted-declarations-rule.mjs` is quoted verbatim and run
 * under two conventions -> `describe('a rule of your own reads the
 * convention (issue #189)')`.
 *
 * Issue #204: the page also quotes the two sidecar conventions,
 * `docs/examples/sidecar-convention.mjs` and
 * `docs/examples/sidecar-snapshot-convention.mjs`; they run on real files,
 * with and without `eslint --cache`, in `./sidecar-conventions.test.ts`.
 *
 * @see ../docs/declaration-conventions.md
 * @see ../docs/examples/dep-line-convention.mjs
 * @see ../docs/examples/sorted-declarations-rule.mjs
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Linter } from 'eslint';
import type { Linter as LinterNS, Rule } from 'eslint';
import { describe, expect, it } from 'vitest';
import shPlugin, { commentPragma } from '../src/index.js';
import type { DeclarationConvention } from '../src/index.js';
import {
  declarationsIn,
  fixDeclarations,
  lintDeclarations,
} from './declaration-convention-harness.js';

const docsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const page = readFileSync(join(docsDir, 'declaration-conventions.md'), 'utf8');
const exampleSource = readFileSync(
  join(docsDir, 'examples', 'dep-line-convention.mjs'),
  'utf8',
).trimEnd();

// The shipped example is plain `.mjs` with no type declarations; asserting
// its shape here is a deliberate, one-time trust boundary.
const depLines = (
  (await import('../docs/examples/dep-line-convention.mjs')) as { default: DeclarationConvention }
).default;

const sidecarSource = readFileSync(
  join(docsDir, 'examples', 'sidecar-convention.mjs'),
  'utf8',
).trimEnd();
const sidecarSnapshotSource = readFileSync(
  join(docsDir, 'examples', 'sidecar-snapshot-convention.mjs'),
  'utf8',
).trimEnd();

const consumerSource = readFileSync(
  join(docsDir, 'examples', 'sorted-declarations-rule.mjs'),
  'utf8',
).trimEnd();
const sortedDeclarations = (
  (await import('../docs/examples/sorted-declarations-rule.mjs')) as { default: Rule.RuleModule }
).default;

describe('the page (criterion 5)', () => {
  it('quotes the shipped example files verbatim in its `mjs` fences', () => {
    const fences = [...page.matchAll(/```mjs\n([\s\S]*?)\n```/g)].map((match) => match[1]);
    expect(fences).toEqual([exampleSource, sidecarSource, sidecarSnapshotSource, consumerSource]);
  });

  it('the example convention is about 15 lines', () => {
    const body = exampleSource.slice(exampleSource.indexOf('const depLines'));
    expect(body.split('\n').length).toBeLessThanOrEqual(20);
  });

  it('explains the interface: both methods, the optional hook, and the declaration shape', () => {
    expect(page).toContain(
      'declaredCommands(sourceCode: ShellSourceCode, file: LintedFile): DeclaredCommand[];',
    );
    expect(page).toContain('removeDeclaration?(');
    expect(page).toContain('): RuleTextEdit | RuleTextEdit[] | null;');
    expect(page).toContain('readonly range: readonly [number, number];');
  });

  it('documents that a `#`-word ends a pragma name list as a trailing remark', () => {
    expect(page).toContain(
      '**Trailing remarks.** The list ends at the first word that starts with `#`.',
    );
    expect(page).toContain('`# uses: jq curl # for the release API`');
  });

  it('shows commentPragma and how to bind it', () => {
    expect(page).toContain("import sh, { commentPragma } from '@eslint-sh/eslint-plugin';");
    expect(page).toContain('settings: { sh: { declarationConvention: commentPragma } },');
    expect(page).toContain('settings: { sh: { declarationConvention: depLines } },');
  });
});

describe('the example convention runs (criterion 5)', () => {
  // "#!/bin/sh\n" is 10 units; "# @dep " is 7 → jq at 17..19; "\n" at 19,
  // line 3 starts at 20 → curl at 27..31.
  const script =
    '#!/bin/sh\n# @dep jq\n# @dep curl\njq . data.json | curl -d @- https://example.test\n';

  it('declares each `# @dep` name with a range covering just the name', () => {
    expect(declarationsIn(script, depLines)).toEqual([
      { name: 'jq', range: [17, 19] },
      { name: 'curl', range: [27, 31] },
    ]);
  });

  it('reaches a rule through settings.sh.declarationConvention', () => {
    const messages = lintDeclarations(script, { convention: depLines });
    expect(messages.map(({ message, line, column }) => ({ message, line, column }))).toEqual([
      { message: 'declared jq', line: 2, column: 8 },
      { message: 'declared curl', line: 3, column: 8 },
    ]);
  });

  it('its edit hook removes one declaration line through ESLint’s fixer', () => {
    expect(fixDeclarations(script, depLines, ['curl'])).toBe(
      '#!/bin/sh\n# @dep jq\njq . data.json | curl -d @- https://example.test\n',
    );
  });

  it('handles CRLF line endings', () => {
    // "# @dep " is 7 → jq at 7..9; the "\r" at 9 is not part of the name.
    expect(declarationsIn('# @dep jq\r\necho\r\n', depLines)).toEqual([
      { name: 'jq', range: [7, 9] },
    ]);
    expect(fixDeclarations('# @dep jq\r\necho\r\n', depLines, ['jq'])).toBe('echo\r\n');
  });

  it('ranges a multibyte name in UTF-16 units', () => {
    // "# 説明 🎉\n" is 8 units (the emoji is a surrogate pair); + "# @dep " (7) → 日本 at 15..17.
    expect(declarationsIn('# 説明 🎉\n# @dep 日本\n', depLines)).toEqual([
      { name: '日本', range: [15, 17] },
    ]);
  });
});

describe('a rule of your own reads the convention (issue #189)', () => {
  /** Lints `code` with the example rule, the convention bound as `binding`. */
  function lintSorted(code: string, binding: unknown): LinterNS.LintMessage[] {
    return new Linter().verify(
      code,
      {
        files: ['**/*.sh'],
        plugins: {
          sh: shPlugin,
          'my-rules': { rules: { 'sorted-declarations': sortedDeclarations } },
        },
        language: 'sh/sh',
        settings: binding === undefined ? {} : { sh: { declarationConvention: binding } },
        rules: { 'my-rules/sorted-declarations': 'error' },
      },
      { filename: 'test.sh' },
    );
  }

  it('reports what the page says under commentPragma, on the name itself', () => {
    expect(page).toContain(
      'With `commentPragma` bound, `# uses: jq curl` reports `curl`: `` Declare `curl` before `jq`. ``',
    );
    // `# uses: jq ` is 11 characters, so `curl` spans columns 12-15 (exclusive end 16).
    expect(
      lintSorted('# uses: jq curl\njq . <<<"$(curl -s x)"\n', commentPragma).map((m) => [
        m.line,
        m.column,
        m.endColumn,
        m.message,
      ]),
    ).toEqual([[1, 12, 16, 'Declare `curl` before `jq`.']]);
  });

  it('reads the `# @dep` convention just the same, after multibyte text', () => {
    // `# café 🚀` is line 1; each `# @dep ` prefix is 7 characters, so names start at column 8.
    const messages = lintSorted('# café 🚀\n# @dep jq\n# @dep curl\n# @dep sed\n', depLines);
    expect(messages.map((m) => [m.line, m.column, m.endColumn, m.message])).toEqual([
      [3, 8, 12, 'Declare `curl` before `jq`.'],
    ]);
  });

  it('is inert with no convention bound', () => {
    expect(lintSorted('# uses: jq curl\n', undefined)).toEqual([]);
  });

  it('rejects a bound value that is not a convention with the built-in error text', () => {
    expect(() => lintSorted('echo hi\n', 'jq')).toThrow(
      'Invalid settings.sh.declarationConvention: expected a declaration convention: an object with a `declaredCommands(sourceCode)` method, but got string "jq".',
    );
  });
});
