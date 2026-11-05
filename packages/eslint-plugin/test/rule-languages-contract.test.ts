/**
 * The `meta.languages` contract (issue #77): every rule the plugin object
 * exports declares `meta.languages` containing exactly the string `"sh/sh"`.
 *
 * ESLint treats a rule with no `meta.languages` as supporting every language,
 * so an omission fails open: the rule is applied to whatever file it is
 * enabled for, and a user who forgets `language: "sh/sh"` sees a misleading
 * JavaScript `Parsing error` instead of ESLint's configuration error naming
 * the language mismatch. Nothing at runtime can detect the omission, so this
 * test is the guard.
 *
 * The contract is checked against the exported plugin object's `rules` map,
 * never a hand-maintained list, so it binds every rule however it was
 * authored (through `createRule` or as a plain object). It holds vacuously
 * while the plugin ships no rules, and covers each rule from the moment it is
 * registered.
 *
 * Only the exact entry `"sh/sh"` satisfies the contract. A wildcard such as
 * `"sh/*"` does not: it would silently approve any language this plugin adds
 * later, for rules written against the shell language only.
 *
 * The check is a pure function, unit-tested on synthetic rule maps below so it
 * is shown to fail (naming the offending rule id) when it should, then applied
 * to the real plugin.
 *
 * @see https://eslint.org/docs/latest/extend/custom-rules#rule-structure —
 *   `meta.languages`
 * @see design/ARCHITECTURE.md — every eslint-sh rule declares
 *   `languages: ["sh/sh"]`
 * @see design/PACKAGES.md — plugin namespace `sh`, language key `sh`
 */
import { describe, expect, it } from 'vitest';
import plugin from '../src/index.js';

/**
 * The language id every rule must list: `"<plugin namespace>/<language
 * key>"`, written out by hand rather than imported, so the test checks the
 * contract and not the factory's own constant.
 */
const REQUIRED_LANGUAGE = 'sh/sh';

/**
 * The slice of a rule definition the contract inspects. `meta` and
 * `meta.languages` are typed loosely because the point is to catch rules
 * that omit or mistype them.
 */
interface RuleLike {
  readonly meta?: { readonly languages?: unknown } | undefined;
}

/**
 * Describes each rule in `rules` that breaks the contract, one line per rule,
 * prefixed with the rule id a user writes in their config
 * (`<namespace>/<rule-name>`). An empty result means every rule complies.
 */
function findLanguageContractViolations(
  namespace: string,
  rules: Readonly<Record<string, RuleLike>>,
): string[] {
  const violations: string[] = [];
  for (const [name, rule] of Object.entries(rules)) {
    const ruleId = `${namespace}/${name}`;
    const languages = rule.meta?.languages;
    if (languages === undefined) {
      violations.push(`${ruleId}: meta.languages is missing; declare ["${REQUIRED_LANGUAGE}"]`);
    } else if (!Array.isArray(languages)) {
      violations.push(
        `${ruleId}: meta.languages is not an array; declare ["${REQUIRED_LANGUAGE}"]`,
      );
    } else if (!languages.includes(REQUIRED_LANGUAGE)) {
      violations.push(
        `${ruleId}: meta.languages ${JSON.stringify(languages)} does not include "${REQUIRED_LANGUAGE}"`,
      );
    }
  }
  return violations;
}

/**
 * Fails, listing every offending rule id, when any rule in `rules` breaks the
 * contract. Used for both the synthetic cases and the real plugin, so the
 * failure the real check would produce is the one tested here.
 */
function assertRulesDeclareShellLanguage(
  namespace: string,
  rules: Readonly<Record<string, RuleLike>>,
): void {
  const violations = findLanguageContractViolations(namespace, rules);
  if (violations.length > 0) {
    throw new Error(
      `Every rule must declare meta.languages containing "${REQUIRED_LANGUAGE}":\n` +
        violations.map((violation) => `  - ${violation}`).join('\n'),
    );
  }
}

/** A minimal rule `create`, so synthetic rules look like real definitions. */
const create = (): Record<string, never> => ({});

describe('meta.languages contract logic', () => {
  it('accepts a rule declaring exactly ["sh/sh"]', () => {
    expect(
      findLanguageContractViolations('sh', { good: { meta: { languages: ['sh/sh'] } } }),
    ).toEqual([]);
  });

  it('accepts a rule whose languages include "sh/sh" alongside others', () => {
    expect(
      findLanguageContractViolations('sh', { multi: { meta: { languages: ['js/js', 'sh/sh'] } } }),
    ).toEqual([]);
  });

  it('accepts an empty rules map', () => {
    expect(findLanguageContractViolations('sh', {})).toEqual([]);
  });

  it('rejects a rule with no meta.languages, naming its rule id', () => {
    expect(findLanguageContractViolations('sh', { 'no-languages': { meta: {} } })).toEqual([
      'sh/no-languages: meta.languages is missing; declare ["sh/sh"]',
    ]);
  });

  it('rejects a rule with no meta at all, naming its rule id', () => {
    expect(findLanguageContractViolations('sh', { 'no-meta': {} })).toEqual([
      'sh/no-meta: meta.languages is missing; declare ["sh/sh"]',
    ]);
  });

  it('rejects a languages array that omits "sh/sh", naming its rule id', () => {
    expect(
      findLanguageContractViolations('sh', { 'js-only': { meta: { languages: ['js/js'] } } }),
    ).toEqual(['sh/js-only: meta.languages ["js/js"] does not include "sh/sh"']);
  });

  it('rejects an empty languages array', () => {
    expect(
      findLanguageContractViolations('sh', { 'empty-languages': { meta: { languages: [] } } }),
    ).toEqual(['sh/empty-languages: meta.languages [] does not include "sh/sh"']);
  });

  it('does not accept the "sh/*" wildcard in place of the exact "sh/sh"', () => {
    expect(
      findLanguageContractViolations('sh', { wildcard: { meta: { languages: ['sh/*'] } } }),
    ).toEqual(['sh/wildcard: meta.languages ["sh/*"] does not include "sh/sh"']);
  });

  it('rejects a languages value that is not an array', () => {
    expect(
      findLanguageContractViolations('sh', {
        'string-languages': { meta: { languages: 'sh/sh' } },
      }),
    ).toEqual(['sh/string-languages: meta.languages is not an array; declare ["sh/sh"]']);
  });

  it('reports only the offending rules among compliant ones', () => {
    expect(
      findLanguageContractViolations('sh', {
        good: { meta: { languages: ['sh/sh'] } },
        bad: { meta: {} },
      }),
    ).toEqual(['sh/bad: meta.languages is missing; declare ["sh/sh"]']);
  });

  it('fails the assertion with a message naming each offending rule id', () => {
    const rules = {
      good: { meta: { languages: ['sh/sh'] }, create },
      'missing-languages': { meta: { type: 'problem' }, create },
      'wrong-languages': { meta: { languages: ['sh/*'] }, create },
    };
    expect(() => {
      assertRulesDeclareShellLanguage('sh', rules);
    }).toThrow(
      'Every rule must declare meta.languages containing "sh/sh":\n' +
        '  - sh/missing-languages: meta.languages is missing; declare ["sh/sh"]\n' +
        '  - sh/wrong-languages: meta.languages ["sh/*"] does not include "sh/sh"',
    );
  });
});

describe('meta.languages contract on the exported plugin', () => {
  it('every rule in plugin.rules declares meta.languages containing "sh/sh"', () => {
    expect(() => {
      assertRulesDeclareShellLanguage(plugin.meta.namespace, plugin.rules);
    }).not.toThrow();
  });
});
