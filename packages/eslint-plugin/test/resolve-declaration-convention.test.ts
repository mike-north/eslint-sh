/**
 * Coverage for https://github.com/mike-north/eslint-sh/issues/96, criteria 3
 * and 4: the rule-side helper that resolves which declaration convention a
 * rule uses, and the configuration error for a value that is not one.
 *
 * Criterion → tests:
 *   - 3 "rule options first, then `settings.sh.declarationConvention`, then
 *     `null`" → `describe('precedence')`; "`null` means the consuming rule is
 *     inert" → `describe('through a real Linter')`.
 *   - 4 "a configured value that doesn't implement `declaredCommands`
 *     produces a clear configuration error naming the offending setting, not
 *     a bare `TypeError` mid-lint" → `describe('non-conventions fail clearly')`.
 *
 * @see https://eslint.org/docs/latest/use/configure/configuration-files#configuring-shared-settings
 * @see https://eslint.org/docs/latest/extend/custom-rule-tutorial#accessing-shared-settings
 */
import type { SettingsConfig } from '@eslint/core';
import { describe, expect, it } from 'vitest';
import { commentPragma } from '../src/index.js';
import type { DeclarationConvention } from '../src/index.js';
import { resolveDeclarationConvention } from '../src/rules/resolve-declaration-convention.js';
import { lintDeclarations } from './declaration-convention-harness.js';

/** Two distinguishable, valid conventions. */
const fromOption: DeclarationConvention = { declaredCommands: () => [] };
const fromSettings: DeclarationConvention = { declaredCommands: () => [] };

/** A rule context reduced to what binding resolution reads. */
function context(options: unknown[], settings: SettingsConfig = {}) {
  return { id: 'sh/consumer', options, settings };
}

/** Calls the resolver and returns what it threw, failing if it did not throw. */
function thrownBy(run: () => unknown): Error {
  try {
    run();
  } catch (error) {
    if (error instanceof Error) return error;
    throw new Error(`threw a non-Error: ${String(error)}`);
  }
  throw new Error('expected resolution to throw');
}

describe('precedence (criterion 3)', () => {
  it('prefers the rule option over the shared setting', () => {
    const resolved = resolveDeclarationConvention(
      context([{ declarationConvention: fromOption }], {
        sh: { declarationConvention: fromSettings },
      }),
    );
    expect(resolved).toBe(fromOption);
  });

  it('falls back to settings.sh.declarationConvention when the rule has no such option', () => {
    const settings = { sh: { declarationConvention: fromSettings } };
    expect(resolveDeclarationConvention(context([], settings))).toBe(fromSettings);
    expect(resolveDeclarationConvention(context([{}], settings))).toBe(fromSettings);
    expect(
      resolveDeclarationConvention(context([{ declarationConvention: undefined }], settings)),
    ).toBe(fromSettings);
  });

  it('returns null when neither source binds a convention', () => {
    expect(resolveDeclarationConvention(context([]))).toBeNull();
    expect(resolveDeclarationConvention(context([{}], { sh: {} }))).toBeNull();
    expect(
      resolveDeclarationConvention(context([], { other: { declarationConvention: fromSettings } })),
    ).toBeNull();
    expect(
      resolveDeclarationConvention(context([], { sh: { declarationConvention: undefined } })),
    ).toBeNull();
  });

  it('accepts a convention with the optional edit hook', () => {
    expect(
      resolveDeclarationConvention(context([], { sh: { declarationConvention: commentPragma } })),
    ).toBe(commentPragma);
  });
});

describe('non-conventions fail clearly (criterion 4)', () => {
  const expectedShape =
    'expected a declaration convention: an object with a `declaredCommands(sourceCode)` method';

  it.each([
    ['a string', 'comment-pragma', 'string "comment-pragma"'],
    ['a number', 42, 'number 42'],
    ['null', null, 'null'],
    ['an array', [], 'an array'],
    [
      'an object without declaredCommands',
      { removeDeclaration: () => null },
      'an object with no `declaredCommands` method',
    ],
    [
      'a misspelled method',
      { declaredcommands: () => [] },
      'an object with no `declaredCommands` method',
    ],
    [
      'a non-function declaredCommands',
      { declaredCommands: ['jq'] },
      'an object whose `declaredCommands` is object, not a function',
    ],
  ])('names settings.sh.declarationConvention for %s', (_label, value, description) => {
    const error = thrownBy(() =>
      resolveDeclarationConvention(context([], { sh: { declarationConvention: value } })),
    );
    expect(error).not.toBeInstanceOf(TypeError);
    expect(error.message).toBe(
      `Invalid settings.sh.declarationConvention: ${expectedShape}, but got ${description}.`,
    );
  });

  it('names the rule option, and the rule, for an invalid rule option', () => {
    const error = thrownBy(() =>
      resolveDeclarationConvention(
        context([{ declarationConvention: {} }], { sh: { declarationConvention: fromSettings } }),
      ),
    );
    expect(error).not.toBeInstanceOf(TypeError);
    expect(error.message).toBe(
      `Invalid option \`declarationConvention\` of rule "sh/consumer": ${expectedShape}, but got an object with no \`declaredCommands\` method.`,
    );
  });

  it('rejects a present but non-function removeDeclaration hook', () => {
    const error = thrownBy(() =>
      resolveDeclarationConvention(
        context([], {
          sh: { declarationConvention: { declaredCommands: () => [], removeDeclaration: true } },
        }),
      ),
    );
    expect(error.message).toBe(
      'Invalid settings.sh.declarationConvention: its optional `removeDeclaration` hook must be a function when present, but got boolean.',
    );
  });
});

describe('through a real Linter (criteria 3 and 4)', () => {
  const script = '#!/bin/sh\n# uses: jq curl\njq . data.json | curl -d @- https://example.test\n';

  it('a convention bound in settings.sh.declarationConvention reaches the rule', () => {
    expect(lintDeclarations(script, { convention: commentPragma }).map((m) => m.message)).toEqual([
      'declared jq',
      'declared curl',
    ]);
  });

  it('with nothing bound, the consuming rule is inert: it reports nothing', () => {
    expect(lintDeclarations(script, {})).toEqual([]);
  });

  it('an invalid setting stops linting with a message naming the setting, not a TypeError', () => {
    const error = thrownBy(() => lintDeclarations(script, { convention: { uses: ['jq'] } }));
    expect(error).not.toBeInstanceOf(TypeError);
    expect(error.message).toContain(
      'Invalid settings.sh.declarationConvention: expected a declaration convention',
    );
  });

  it('ESLint refuses a convention object passed as a rule option, because it clones rule options', () => {
    // ESLint flat config copies every rule's options with `structuredClone`,
    // which cannot copy functions. This is why the documented binding is
    // `settings.sh.declarationConvention`.
    const error = thrownBy(() => lintDeclarations(script, { optionConvention: commentPragma }));
    expect(error.message).toContain('could not be cloned');
  });
});
