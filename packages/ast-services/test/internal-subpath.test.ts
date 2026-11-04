/**
 * The internal subpath (issue #181 review): `harvestEnumeratedCommands`, which the ESLint plugin
 * uses to share its command sites with the harvest, is exported from
 * `@eslint-sh/ast-services/internal` and not from the package root, whose surface is stable.
 * The packed-install test checks the same through the published `exports`.
 */
import { parseSync } from 'sh-ast';
import { enumerateCommands } from 'sh-ast/analyze';
import { describe, expect, it } from 'vitest';
import * as root from '../src/index.js';
import * as internal from '../src/internal.js';

describe('@eslint-sh/ast-services/internal', () => {
  it('exports harvestEnumeratedCommands, and nothing else', () => {
    expect(Object.keys(internal)).toEqual(['harvestEnumeratedCommands']);
  });

  it('is not reachable from the package root', () => {
    expect(Object.keys(root)).not.toContain('harvestEnumeratedCommands');
    expect(Object.keys(root)).not.toContain('_harvestEnumeratedCommands');
  });

  it('harvests the given sites exactly as harvestFileCommands harvests the file', () => {
    const file = parseSync('sudo -u x curl a | jq .\n"$x"\n');
    const sites = enumerateCommands(file);
    const usages = internal.harvestEnumeratedCommands(file, sites);
    expect(usages.map(({ name }) => name)).toEqual(['sudo', 'curl', 'jq', null]);
    // The usages point at the very site objects passed in: no second enumeration.
    expect(usages.map(({ site }) => sites.indexOf(site))).toEqual([0, 0, 1, 2]);
    expect(usages.map(({ node: _n, site: _s, ...fields }) => fields)).toEqual(
      root.harvestFileCommands(file).map(({ node: _n, site: _s, ...fields }) => fields),
    );
  });
});
