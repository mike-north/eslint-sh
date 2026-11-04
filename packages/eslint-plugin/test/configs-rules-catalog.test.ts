/**
 * The shipped presets match the rule catalog
 * (https://github.com/mike-north/eslint-sh/issues/101, criterion 4).
 *
 * The catalog table in design/RULES.md is the spec for preset membership:
 * its **Configs** column marks each rule `R` (`recommended`) and/or `A`
 * (`agent-authored`), with `*` flagging rules inert until configured. This
 * test reads that table from the file itself, so editing the table or a
 * preset alone fails it. For every catalog rule that exists in the registry,
 * membership in each preset must equal the column; a rule the catalog lists
 * but the registry does not ship yet is reported as a skipped test, named so
 * the output lists it. A namespace row (`compat/*`) covers every registered
 * rule in that namespace (`compat/no-mapfile`) that has no row of its own.
 *
 * The `3.2` column is the `bash-3.2` preset and `P` the `posix-portable` one
 * (issue #154), checked by the same function.
 *
 * Membership only: severities are criterion 1 and 2's concern
 * (`configs-membership.test.ts`), since the table does not carry them.
 *
 * @see ../../../design/RULES.md
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import sh from '../src/index.js';

const RULES_MD = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'design',
  'RULES.md',
);

/** One row of the catalog table: a rule and the presets its Configs column names. */
interface CatalogRow {
  /** The rule name as the table writes it, without backticks (`require-shebang`, `compat/*`). */
  readonly rule: string;
  /** The Configs column split on commas, `*` markers removed (`['R', 'A']`, `['3.2', 'P']`). */
  readonly configs: readonly string[];
}

/** Splits a markdown table row into trimmed cells, dropping the empty edges outside the outer pipes. */
function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

/**
 * Parses the catalog table: the first table whose header row starts with
 * `Rule | Configs`. Throws if no such table exists or a row is malformed,
 * so a reshaped catalog fails loudly instead of yielding zero rows to check.
 */
function parseCatalog(markdown: string): CatalogRow[] {
  const lines = markdown.split('\n');
  const headerIndex = lines.findIndex((line) => {
    const [first, second] = cells(line);
    return line.trim().startsWith('|') && first === 'Rule' && second === 'Configs';
  });
  if (headerIndex === -1) {
    throw new Error('design/RULES.md has no table with a "| Rule | Configs |" header');
  }

  const rows: CatalogRow[] = [];
  // Skip the header and its `|---|` delimiter row; the table ends at the first non-row line.
  for (const line of lines.slice(headerIndex + 2)) {
    if (!line.trim().startsWith('|')) break;
    const [ruleCell, configsCell] = cells(line) as [string, string?];
    const rule = /^`([^`]+)`/.exec(ruleCell)?.[1];
    if (rule === undefined || configsCell === undefined) {
      throw new Error(`Malformed catalog row: ${line}`);
    }
    const configs = configsCell
      .split(',')
      .map((token) => token.trim().replace(/\*+$/, ''))
      .filter((token) => token !== '');
    rows.push({ rule, configs });
  }
  return rows;
}

/**
 * Whether the catalog row named `pattern` covers the registered rule `rule`:
 * by exact name, or as a namespace row (`compat/*`) that stands for every rule
 * in that namespace (`compat/no-mapfile`).
 */
function rowCovers(pattern: string, rule: string): boolean {
  return pattern === rule || (pattern.endsWith('/*') && rule.startsWith(pattern.slice(0, -1)));
}

/**
 * The catalog row that specifies `rule`: its own row when the catalog has one
 * (`compat/shebang-matches-dialect`), otherwise the namespace row that covers
 * it (`compat/*` for `compat/no-mapfile`), otherwise `undefined`.
 */
function rowFor(rows: readonly CatalogRow[], rule: string): CatalogRow | undefined {
  return rows.find((row) => row.rule === rule) ?? rows.find((row) => rowCovers(row.rule, rule));
}

const catalog = parseCatalog(readFileSync(RULES_MD, 'utf8'));
const registered = Object.keys(sh.rules);
/** One entry per registered rule that has a catalog row, carrying that row's Configs. */
const implemented: CatalogRow[] = registered.flatMap((rule) => {
  const row = rowFor(catalog, rule);
  return row === undefined ? [] : [{ rule, configs: row.configs }];
});
const notImplemented = catalog.filter(
  (row) => !registered.some((rule) => rowFor(catalog, rule) === row),
);

/** The rule names (without `sh/`) a preset enables. */
function presetMembers(preset: { rules?: Record<string, unknown> }): string[] {
  return Object.keys(preset.rules ?? {}).map((key) => key.replace(/^sh\//, ''));
}

/** Asserts the presets enable `rule` exactly where its catalog row's Configs column says. */
function expectMembershipMatches({ rule, configs }: CatalogRow): void {
  expect(presetMembers(sh.configs['bash-3.2']).includes(rule), 'bash-3.2').toBe(
    configs.includes('3.2'),
  );
  expect(presetMembers(sh.configs['posix-portable']).includes(rule), 'posix-portable').toBe(
    configs.includes('P'),
  );
  expect(presetMembers(sh.configs.recommended).includes(rule), 'recommended').toBe(
    configs.includes('R'),
  );
  expect(presetMembers(sh.configs['agent-authored']).includes(rule), 'agent-authored').toBe(
    configs.includes('A'),
  );
}

describe('the catalog parser', () => {
  it('reads the catalog rows, including both inert and multi-config rules', () => {
    // Hand-picked rows from the table, so a parser that misreads it fails here first.
    expect(catalog).toContainEqual({ rule: 'require-strict-mode', configs: ['R', 'A', 'P'] });
    expect(catalog).toContainEqual({ rule: 'no-dynamic-invocation', configs: ['A'] });
    expect(catalog).toContainEqual({ rule: 'require-network-wrapper', configs: ['A'] });
    expect(catalog).toContainEqual({ rule: 'compat/*', configs: ['3.2', 'P'] });
  });

  it('covers a namespaced rule with its namespace row, and only that rule namespace', () => {
    expect(rowCovers('compat/*', 'compat/no-mapfile')).toBe(true);
    expect(rowCovers('compat/*', 'no-mapfile')).toBe(false);
    expect(rowCovers('compat/*', 'compatible-rule')).toBe(false);
    expect(rowCovers('no-eval', 'no-eval')).toBe(true);
    expect(rowCovers('no-eval', 'no-eval-extra')).toBe(false);
  });

  it("prefers a rule's own row over the namespace row that also covers it", () => {
    const rows: CatalogRow[] = [
      { rule: 'compat/own-row', configs: ['R'] },
      { rule: 'compat/*', configs: ['3.2'] },
    ];
    expect(rowFor(rows, 'compat/own-row')).toEqual({ rule: 'compat/own-row', configs: ['R'] });
    expect(rowFor(rows, 'compat/other')).toEqual({ rule: 'compat/*', configs: ['3.2'] });
    expect(rowFor(rows, 'unlisted')).toBeUndefined();
  });

  it('rejects markdown without a catalog table', () => {
    expect(() => parseCatalog('# No table here\n\n| A | B |\n|---|---|\n')).toThrow(
      /no table with a "\| Rule \| Configs \|" header/,
    );
  });

  it('rejects a catalog row without a backticked rule name', () => {
    const markdown = '| Rule | Configs |\n|---|---|\n| require-shebang | R, A |\n';
    expect(() => parseCatalog(markdown)).toThrow(/Malformed catalog row/);
  });
});

describe('preset membership matches the catalog Configs column (criterion 4)', () => {
  it('every registered rule has a catalog row', () => {
    expect(registered.filter((rule) => rowFor(catalog, rule) === undefined)).toEqual([]);
  });

  it.each(implemented)(
    '$rule: recommended iff R, agent-authored iff A, bash-3.2 iff 3.2, posix-portable iff P',
    expectMembershipMatches,
  );

  it('neither preset enables a rule the catalog does not assign to it', () => {
    const configsOf = (rule: string) => rowFor(catalog, rule)?.configs ?? [];
    const stray = (preset: { rules?: Record<string, unknown> }, marker: string) =>
      presetMembers(preset).filter((rule) => !configsOf(rule).includes(marker));

    expect(stray(sh.configs.recommended, 'R')).toEqual([]);
    expect(stray(sh.configs['agent-authored'], 'A')).toEqual([]);
    expect(stray(sh.configs['bash-3.2'], '3.2')).toEqual([]);
    expect(stray(sh.configs['posix-portable'], 'P')).toEqual([]);
  });

  // One skipped test per catalog rule the registry does not ship yet, so the run lists them.
  // Each carries the same check the implemented rules run, ready for when the rule lands.
  it.skip.each(notImplemented)('$rule: not implemented yet, skipped', expectMembershipMatches);
});
