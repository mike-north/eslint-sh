/**
 * The docs-page gate (issue #89 criterion 5): every built-in rule in the
 * registry has a committed docs page at `docs/rules/<rule-name>.md`, every
 * docs page there belongs to a registered rule, and each rule's
 * `meta.docs.url` points at its own page. The committed template
 * `docs/rules/_template.md` and the rules index `README.md` describe the
 * collection rather than individual rules. The template must carry the
 * sections every rule page needs.
 *
 * The comparison is a pure function, unit-tested on synthetic inputs below so
 * the gate is shown to fail when it should, then applied to the real registry
 * and the real `docs/rules/` directory.
 *
 * @see design/RULES.md — "Every rule declares `meta.languages: ["sh/sh"]`, ships
 *   `RuleTester` fixtures, a docs page"
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ruleDocsUrl } from '../src/rules/create-rule.js';
import { rules } from '../src/rules/index.js';

const docsRulesDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'rules');

/** The template's file name; it documents no rule, so the orphan check skips it. */
const TEMPLATE_FILE = '_template.md';

/** What the gate found wrong; both lists empty means the gate passes. */
interface DocsPageMismatches {
  /** Registered rules with no `<rule-name>.md` page. */
  readonly missingPages: readonly string[];
  /** Individual `*.md` rule pages with no registered rule. */
  readonly orphanPages: readonly string[];
}

/**
 * Compares registered rule names against the file names found in
 * `docs/rules/`. Non-markdown files, the template, and the index do not
 * represent individual rules and cannot be orphans.
 */
function findDocsPageMismatches(
  ruleNames: readonly string[],
  docsFiles: readonly string[],
): DocsPageMismatches {
  const pages = new Set(
    docsFiles.filter(
      (file) => file.endsWith('.md') && file !== TEMPLATE_FILE && file !== 'README.md',
    ),
  );
  const names = new Set(ruleNames);
  return {
    missingPages: ruleNames.filter((name) => !pages.has(`${name}.md`)).sort(),
    orphanPages: [...pages].filter((page) => !names.has(page.slice(0, -'.md'.length))).sort(),
  };
}

/**
 * Every file under `dir`, as paths relative to it with `/` separators. A rule
 * named `group/name` is documented at `group/name.md`, so pages nest.
 */
function docsPagePaths(dir: string, prefix = ''): string[] {
  return readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? docsPagePaths(dir, `${prefix}${entry.name}/`)
      : [`${prefix}${entry.name}`],
  );
}

describe('docs-page gate logic (criterion 5)', () => {
  it('passes when every rule has exactly one page and the template is present', () => {
    expect(
      findDocsPageMismatches(['a-rule', 'b-rule'], ['a-rule.md', 'b-rule.md', '_template.md']),
    ).toEqual({ missingPages: [], orphanPages: [] });
  });

  it('reports a registered rule that has no docs page', () => {
    expect(findDocsPageMismatches(['a-rule', 'b-rule'], ['a-rule.md', '_template.md'])).toEqual({
      missingPages: ['b-rule'],
      orphanPages: [],
    });
  });

  it('reports a docs page that has no registered rule', () => {
    expect(findDocsPageMismatches(['a-rule'], ['a-rule.md', 'stale-rule.md'])).toEqual({
      missingPages: [],
      orphanPages: ['stale-rule.md'],
    });
  });

  it('exempts the template and collection index from the orphan check', () => {
    expect(findDocsPageMismatches([], ['_template.md', 'README.md', '_other.md'])).toEqual({
      missingPages: [],
      orphanPages: ['_other.md'],
    });
  });

  it('matches a grouped rule name to its nested page', () => {
    expect(findDocsPageMismatches(['group/a-rule'], ['group/a-rule.md'])).toEqual({
      missingPages: [],
      orphanPages: [],
    });
  });

  it('does not accept a grouped rule documented outside its group directory', () => {
    expect(findDocsPageMismatches(['group/a-rule'], ['a-rule.md'])).toEqual({
      missingPages: ['group/a-rule'],
      orphanPages: ['a-rule.md'],
    });
  });

  it('ignores files that are not markdown pages', () => {
    expect(findDocsPageMismatches([], ['.DS_Store', 'notes.txt'])).toEqual({
      missingPages: [],
      orphanPages: [],
    });
  });
});

describe('docs/rules matches the rule registry (criterion 5)', () => {
  it('has a docs page for every registered rule and a registered rule for every docs page', () => {
    expect(findDocsPageMismatches(Object.keys(rules), docsPagePaths(docsRulesDir))).toEqual({
      missingPages: [],
      orphanPages: [],
    });
  });

  it("points every registered rule's meta.docs.url at its own docs page", () => {
    for (const [name, rule] of Object.entries(rules)) {
      expect(rule.meta?.docs?.url, name).toBe(ruleDocsUrl(name));
    }
  });
});

describe('docs/rules/_template.md (criterion 5)', () => {
  const headings = readFileSync(join(docsRulesDir, TEMPLATE_FILE), 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('#'))
    .map((line) => line.trim());

  it.each([
    '## Rule details',
    '## Options',
    '## Examples',
    '### Incorrect',
    '### Correct',
    '## When not to use it',
    '## Relationship to shellcheck',
  ])('has the section %s', (heading) => {
    expect(headings).toContain(heading);
  });
});
