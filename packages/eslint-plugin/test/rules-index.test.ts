/**
 * The shipped rules index is an adoption guide for exactly the public registry.
 * Check both coverage and actionable metadata so new rules, preset changes,
 * and fix capabilities cannot silently leave the guide stale.
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import sh from '../src/index.js';

/** Each linked rule row has the rule id and its adoption facts. */
interface IndexRow {
  /** Registry key without the public `sh/` namespace. */
  readonly name: string;
  /** Package-relative link to the rule's full contract and examples. */
  readonly link: string;
  /** Preset names as documented, including any explanatory text. */
  readonly configs: string;
  /** Whether automatic editing is available, with any applicability limits. */
  readonly autofix: string;
  /** Whether the rule offers editor suggestions requiring an explicit choice. */
  readonly suggestions: string;
  /** The policy a reader can expect enabling this rule to enforce. */
  readonly description: string;
}

/** Reads only linked, namespaced rule rows; malformed or missing rows fail coverage. */
function readIndex(): IndexRow[] {
  const indexUrl = new URL('../docs/rules/README.md', import.meta.url);
  expect(existsSync(indexUrl), 'the shipped rules index exists').toBe(true);
  return readFileSync(indexUrl, 'utf8')
    .split('\n')
    .flatMap((line) => {
      const cells = line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim());
      const match = /^\[`sh\/([^`]+)`\]\(([^)]+)\)$/.exec(cells[0] ?? '');
      if (match === null) {
        return [];
      }
      expect(cells).toHaveLength(5);
      return [
        {
          name: match[1],
          link: match[2],
          configs: cells[1],
          autofix: cells[2],
          suggestions: cells[3],
          description: cells[4],
        },
      ];
    });
}

describe('shipped rules index (issue #102 criterion 2)', () => {
  it('lists exactly the registered rules, once each', () => {
    expect(
      readIndex()
        .map(({ name }) => name)
        .sort(),
    ).toEqual(Object.keys(sh.rules).sort());
  });

  it('links each rule page and describes its presets, fixes, suggestions, and purpose', () => {
    for (const row of readIndex()) {
      const rule = sh.rules[row.name];
      expect(rule, row.name).toBeDefined();
      expect(row.link).toBe(`./${row.name}.md`);
      const configs = [...row.configs.matchAll(/`([^`]+)`/g)].map((match) => match[1]).sort();
      const expectedConfigs = Object.entries(sh.configs)
        .filter(([, config]) => Object.hasOwn(config.rules ?? {}, `sh/${row.name}`))
        .map(([name]) => name)
        .sort();
      expect(configs, row.name).toEqual(expectedConfigs);
      expect(row.autofix, row.name).toMatch(rule.meta?.fixable ? /^Yes\b/ : /^No$/);
      expect(row.suggestions, row.name).toBe(rule.meta?.hasSuggestions ? 'Yes' : 'No');
      expect(row.description, row.name).not.toBe('');
    }
  });
});
