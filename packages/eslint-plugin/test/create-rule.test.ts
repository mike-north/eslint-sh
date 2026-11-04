/**
 * Runtime behavior of the internal `createRule` factory (issue #89, criteria
 * 1 and 2):
 *
 * - the returned rule's `meta.languages` is exactly `["sh/sh"]`, and ESLint
 *   therefore refuses to run it on a non-shell language;
 * - `meta.docs.url` is derived from the rule name;
 * - inside `create(context)`, `context.sourceCode` is a `ShellSourceCode` and
 *   visitors receive lint-view `ShellNode`s (lowercase fields, UTF-16 ranges),
 *   matched by selectors written in the view's spelling.
 *
 * The compile-time half of criteria 1 and 2 lives in
 * `./create-rule-types.test.ts`.
 *
 * @see https://eslint.org/docs/latest/extend/custom-rules#rule-structure — `meta.languages`
 * @see design/ARCHITECTURE.md — every eslint-sh rule declares `languages: ["sh/sh"]`
 */
import { Linter } from 'eslint';
import type { Plugin } from '@eslint/core';
import { describe, expect, it } from 'vitest';
import { ShellSourceCode } from '../src/language/shell-source-code.js';
import type { ShellNode } from '../src/language/syntax-view.js';
import { createRule } from '../src/rules/create-rule.js';
import { verifyShell } from './helpers.js';

/** A minimal valid spec; individual tests override what they examine. */
function makeRule() {
  return createRule<[], 'found'>({
    name: 'my-rule',
    meta: {
      type: 'problem',
      docs: { description: 'probe rule', recommended: true },
      schema: [],
      messages: { found: 'found it' },
    },
    create: () => ({}),
  });
}

describe('createRule: factory-owned metadata (criterion 1)', () => {
  it('sets meta.languages to exactly ["sh/sh"]', () => {
    expect(makeRule().meta.languages).toEqual(['sh/sh']);
  });

  it('sets meta.docs.url to the rule docs page derived from the rule name', () => {
    expect(makeRule().meta.docs?.url).toBe(
      'https://github.com/mike-north/eslint-sh/blob/main/packages/eslint-plugin/docs/rules/my-rule.md',
    );
  });

  it('keeps every author-supplied meta field alongside the factory-owned ones', () => {
    const meta = makeRule().meta;
    expect(meta.type).toBe('problem');
    expect(meta.schema).toEqual([]);
    expect(meta.messages).toEqual({ found: 'found it' });
    expect(meta.docs?.description).toBe('probe rule');
    expect(meta.docs?.recommended).toBe(true);
  });

  it('gives a rule with no author docs a docs object holding only the url', () => {
    const rule = createRule({ name: 'bare', meta: { schema: [] }, create: () => ({}) });
    expect(rule.meta.docs).toEqual({
      url: 'https://github.com/mike-north/eslint-sh/blob/main/packages/eslint-plugin/docs/rules/bare.md',
    });
  });

  it('overrides languages and docs.url supplied by an untyped caller', () => {
    // The definition type forbids these fields (see create-rule-types.test.ts);
    // this cast simulates a JavaScript caller that bypasses the types.
    const untypedMeta = {
      schema: [],
      languages: ['js/js'],
      docs: { url: 'https://example.com/elsewhere' },
    } as unknown as Parameters<typeof createRule>[0]['meta'];
    const rule = createRule({ name: 'sneaky', meta: untypedMeta, create: () => ({}) });
    expect(rule.meta.languages).toEqual(['sh/sh']);
    expect(rule.meta.docs?.url).toBe(
      'https://github.com/mike-north/eslint-sh/blob/main/packages/eslint-plugin/docs/rules/sneaky.md',
    );
  });

  it('makes ESLint reject the rule when it is configured on a non-shell language', () => {
    const probe: Plugin = { rules: { 'my-rule': makeRule() } };
    const linter = new Linter();
    // No `language` key: the file is linted as ESLint's default `js/js`.
    const lintJs = () =>
      linter.verify(
        'const x = 1;\n',
        { files: ['**/*.js'], plugins: { probe }, rules: { 'probe/my-rule': 'error' } },
        { filename: 'test.js' },
      );
    // Match only the facts the error must carry (the rejected language and
    // rule id), not ESLint's exact wording, which may change between releases.
    expect(lintJs).toThrow(/"js\/js"/u);
    expect(lintJs).toThrow(/"probe\/my-rule"/u);
  });
});

describe('createRule: typed rule context (criterion 2)', () => {
  /** Lints `code` with a `createRule` rule whose `CallExpr` visitor records what it saw. */
  function observe(code: string, selector: string) {
    const seen: { sourceCode: unknown; node: ShellNode }[] = [];
    const rule = createRule({
      name: 'observer',
      meta: { schema: [] },
      create(context) {
        return {
          [selector](node) {
            seen.push({ sourceCode: context.sourceCode, node });
          },
        };
      },
    });
    const messages = verifyShell(code, {
      plugins: { probe: { rules: { observer: rule } } },
      rules: { 'probe/observer': 'error' },
    });
    return { seen, messages };
  }

  it('passes a ShellSourceCode as context.sourceCode', () => {
    const { seen, messages } = observe('echo hi\n', 'CallExpr');
    expect(messages).toEqual([]);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.sourceCode).toBeInstanceOf(ShellSourceCode);
  });

  it('passes lint-view nodes (type + lowercase fields), never faithful sh-ast records', () => {
    const { seen } = observe('echo hi\n', 'CallExpr');
    expect(seen).toHaveLength(1);
    const [{ node }] = seen as [{ node: ShellNode }];
    expect(node.type).toBe('CallExpr');
    if (node.type !== 'CallExpr') throw new Error('expected a CallExpr');
    expect(Array.isArray(node.args)).toBe(true);
    // sh-ast's faithful records spell these `Type` / `Args` / `Pos` / `End`.
    expect(node).not.toHaveProperty('Type');
    expect(node).not.toHaveProperty('Args');
    expect(node).not.toHaveProperty('Pos');
    expect(node).not.toHaveProperty('End');
  });

  it("matches selectors written in the view's spelling, e.g. CallExpr[args.0.parts.0.value='jq']", () => {
    // `echo 🎉; jq .`: only the second command is `jq`.
    const { seen } = observe('echo 🎉; jq .\n', "CallExpr[args.0.parts.0.value='jq']");
    expect(seen).toHaveLength(1);
    // UTF-16 offsets: `echo ` is 5 code units, 🎉 is 2 (a surrogate pair),
    // `; ` is 2, so `jq .` spans [9, 13). Its UTF-8 byte offset would be 11.
    expect(seen[0]?.node.range).toEqual([9, 13]);
    // `loc` columns are 1-based (`ShellLanguage.columnStart === 1`), counted
    // in the same UTF-16 code units as `range`.
    expect(seen[0]?.node.loc).toEqual({
      start: { line: 1, column: 10 },
      end: { line: 1, column: 14 },
    });
  });
});
