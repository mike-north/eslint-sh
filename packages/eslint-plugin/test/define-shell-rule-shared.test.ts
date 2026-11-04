/**
 * Issue #189, criterion 4: the built-in rules are built with the same
 * exported `defineShellRule` a rule pack uses, so there is one implementation
 * of `meta.languages` and the shell rule types.
 *
 * The helper's module is wrapped in a spy before the rule registry loads, so
 * every rule the registry builds at import time is recorded. The test then
 * requires each registered rule object to be one of the helper's own return
 * values: a rule that set `meta.languages` some other way (a plain object, or
 * a second factory) would not be.
 */
import { describe, expect, it, vi } from 'vitest';
import type * as DefineShellRuleModule from '../src/rules/define-shell-rule.js';

vi.mock('../src/rules/define-shell-rule.js', async (importOriginal) => {
  const original = await importOriginal<typeof DefineShellRuleModule>();
  return { ...original, defineShellRule: vi.fn(original.defineShellRule) };
});

const { default: plugin, defineShellRule } = await import('../src/index.js');

describe('built-in rules share the public defineShellRule (criterion 4)', () => {
  it('the entry point exports the helper the registry was built with', () => {
    expect(vi.isMockFunction(defineShellRule)).toBe(true);
  });

  it('every registered rule is a value returned by defineShellRule', () => {
    const built = new Set<unknown>(
      vi.mocked(defineShellRule).mock.results.map((result) => result.value as unknown),
    );
    const notFromHelper = Object.entries(plugin.rules)
      .filter(([, rule]) => !built.has(rule))
      .map(([name]) => name);

    expect(Object.keys(plugin.rules).length).toBeGreaterThan(0);
    expect(notFromHelper).toEqual([]);
  });
});
