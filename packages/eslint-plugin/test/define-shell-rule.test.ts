/**
 * Runtime half of issue #189: the public rule-authoring API, used exactly as a
 * rule pack uses it, through the package entry point.
 *
 * Criterion → tests:
 *   - 1 "an author can't omit `meta.languages`" → `describe('defineShellRule
 *     owns meta.languages')`, including ESLint's refusal to run the rule on
 *     JavaScript.
 *   - 2 "resolve the bound convention with the same validation and error text
 *     the built-in rules use" → `describe('resolveDeclarationConvention from
 *     the entry point')`.
 *   - 3 (runtime side) "`context.sourceCode` is `ShellSourceCode`" →
 *     `describe('the rule context')`.
 *
 * The compile-time half lives in `./define-shell-rule-types.test.ts`; that
 * built-in rules go through this same helper is
 * `./define-shell-rule-shared.test.ts`.
 */
import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import shPlugin, {
  ShellSourceCode,
  commentPragma,
  defineShellRule,
  resolveDeclarationConvention,
} from '../src/index.js';
import type { ShellNode } from '../src/index.js';
import { verifyShell } from './helpers.js';

describe('defineShellRule owns meta.languages', () => {
  it('sets meta.languages to exactly ["sh/sh"] and keeps every author-written meta field', () => {
    const rule = defineShellRule({
      meta: {
        type: 'problem',
        fixable: 'code',
        docs: { description: 'probe', url: 'https://example.invalid/probe' },
        schema: [],
        messages: { found: 'found it' },
      },
      create: () => ({}),
    });

    expect(rule.meta).toEqual({
      type: 'problem',
      fixable: 'code',
      docs: { description: 'probe', url: 'https://example.invalid/probe' },
      schema: [],
      messages: { found: 'found it' },
      languages: ['sh/sh'],
    });
  });

  it('replaces languages, and drops the deprecated language key, from an untyped caller', () => {
    // The spec type forbids both fields (see define-shell-rule-types.test.ts);
    // this cast stands in for a JavaScript caller that bypasses the types.
    const untypedMeta = {
      schema: [],
      languages: ['js/js', 'sh/sh'],
      language: 'js/js',
    } as unknown as Parameters<typeof defineShellRule>[0]['meta'];
    const rule = defineShellRule({ meta: untypedMeta, create: () => ({}) });

    expect(rule.meta).toEqual({ schema: [], languages: ['sh/sh'] });
  });

  it('treats a missing meta from an untyped caller as empty, and the rule still runs', () => {
    // ESLint accepts a rule with no `meta`; the spec type requires it, so this
    // cast stands in for a JavaScript caller that leaves it out.
    const untypedSpec = {
      create: (context: { report(descriptor: unknown): void }) => ({
        File(node: ShellNode) {
          context.report({ node, message: 'no meta' });
        },
      }),
    } as unknown as Parameters<typeof defineShellRule>[0];
    const rule = defineShellRule(untypedSpec);

    expect(rule.meta).toEqual({ languages: ['sh/sh'] });
    const messages = verifyShell('echo hi\n', {
      plugins: { pack: { rules: { probe: rule } } },
      rules: { 'pack/probe': 'error' },
    });
    expect(messages.map((m) => [m.ruleId, m.line, m.column, m.message])).toEqual([
      ['pack/probe', 1, 1, 'no meta'],
    ]);
  });

  it('makes ESLint refuse the rule when it is enabled for JavaScript', () => {
    const rule = defineShellRule({ meta: { schema: [] }, create: () => ({}) });
    // No `language` key: the entry resolves to ESLint's default `js/js`.
    const lintJs = () =>
      new Linter().verify(
        'const x = 1;\n',
        {
          files: ['**/*.js'],
          plugins: { pack: { rules: { probe: rule } } },
          rules: { 'pack/probe': 'error' },
        },
        { filename: 'test.js' },
      );
    // Only the facts the error must carry, not ESLint's exact wording.
    expect(lintJs).toThrow(/"js\/js"/u);
    expect(lintJs).toThrow(/"pack\/probe"/u);
  });
});

describe('the rule context', () => {
  it('passes a ShellSourceCode and lint-view nodes, and reports with the declared messages', () => {
    const seen: { sourceCode: unknown; node: ShellNode }[] = [];
    const rule = defineShellRule({
      meta: { schema: [], messages: { found: 'found {{name}}' } },
      create(context) {
        return {
          CallExpr(node) {
            seen.push({ sourceCode: context.sourceCode, node });
            const name = context.sourceCode.getCommandName(node);
            if (name !== null) context.report({ node, messageId: 'found', data: { name } });
          },
        };
      },
    });

    // `echo 🎉; jq .`: 🎉 is two UTF-16 code units, so `jq` starts at column 10.
    const messages = verifyShell('echo 🎉; jq .\n', {
      plugins: { pack: { rules: { probe: rule } } },
      rules: { 'pack/probe': 'error' },
    });

    expect(seen.map(({ node }) => node.type)).toEqual(['CallExpr', 'CallExpr']);
    expect(seen[0]?.sourceCode).toBeInstanceOf(ShellSourceCode);
    expect(messages.map((m) => [m.ruleId, m.line, m.column, m.message])).toEqual([
      ['pack/probe', 1, 1, 'found echo'],
      ['pack/probe', 1, 10, 'found jq'],
    ]);
  });
});

describe('resolveDeclarationConvention from the entry point', () => {
  /** A third consumer of the bound convention, written the way a rule pack writes one. */
  const countDeclared = defineShellRule({
    meta: { schema: [], messages: { count: 'declares {{count}}' } },
    create(context) {
      const convention = resolveDeclarationConvention(context);
      if (convention === null) return {};
      return {
        File(node) {
          const count = String(convention.declaredCommands(context.sourceCode, context).length);
          context.report({ node, messageId: 'count', data: { count } });
        },
      };
    },
  });

  /** Lints `code` with the pack rule and the built-in consumer, under `settings`. */
  function lint(code: string, rule: string, settings: Record<string, unknown>) {
    return new Linter().verify(
      code,
      {
        files: ['**/*.sh'],
        plugins: {
          sh: shPlugin,
          pack: { rules: { 'count-declared': countDeclared } },
        },
        language: 'sh/sh',
        settings,
        rules: { [rule]: 'error' },
      },
      { filename: 'test.sh' },
    );
  }

  it('resolves the bound settings.sh.declarationConvention', () => {
    const messages = lint('# uses: jq curl\njq . <<<"$(curl -s x)"\n', 'pack/count-declared', {
      sh: { declarationConvention: commentPragma },
    });
    expect(messages.map((m) => m.message)).toEqual(['declares 2']);
  });

  it('is inert with no convention bound', () => {
    expect(lint('# uses: jq\n', 'pack/count-declared', {})).toEqual([]);
  });

  it.each([
    [
      'a string',
      'jq',
      'Invalid settings.sh.declarationConvention: expected a declaration convention: an object with a `declaredCommands(sourceCode)` method, but got string "jq".',
    ],
    [
      'an object without declaredCommands',
      { removeDeclaration: () => null },
      'Invalid settings.sh.declarationConvention: expected a declaration convention: an object with a `declaredCommands(sourceCode)` method, but got an object with no `declaredCommands` method.',
    ],
    [
      'a non-function removeDeclaration',
      { declaredCommands: () => [], removeDeclaration: 'no' },
      'Invalid settings.sh.declarationConvention: its optional `removeDeclaration` hook must be a function when present, but got string.',
    ],
  ])('rejects %s with the same error text as the built-in consumers', (_label, value, expected) => {
    const settings = { sh: { declarationConvention: value } };
    const errorOf = (rule: string) => {
      try {
        lint('echo hi\n', rule, settings);
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
      return 'did not throw';
    };

    // ESLint prefixes the rule's own error with the file and rule it came from.
    expect(errorOf('pack/count-declared')).toContain(expected);
    expect(errorOf('sh/no-undeclared-commands')).toContain(expected);
    expect(errorOf('sh/no-unused-declarations')).toContain(expected);
  });

  it('names a rule option binding by the rule id it was configured on', () => {
    expect(() =>
      resolveDeclarationConvention({
        id: 'pack/count-declared',
        options: [{ declarationConvention: 42 }],
        settings: {},
      }),
    ).toThrow(
      'Invalid option `declarationConvention` of rule "pack/count-declared": expected a declaration convention: an object with a `declaredCommands(sourceCode)` method, but got number 42.',
    );
  });
});
