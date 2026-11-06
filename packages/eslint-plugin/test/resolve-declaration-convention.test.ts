/** Shared declaration binding is settings-only; invalid policies fail before a rule consumes them. */
import type { SettingsConfig } from '@eslint/core';
import { describe, expect, it } from 'vitest';
import { commentPragma } from '../src/index.js';
import type { DeclarationConvention } from '../src/index.js';
import { resolveDeclarationConvention } from '../src/rules/resolve-declaration-convention.js';
import { lintDeclarations } from './declaration-convention-harness.js';

/** A valid project-wide declaration policy. */
const fromSettings: DeclarationConvention = { declaredCommands: () => [] };

/** A rule context reduced to what binding resolution reads. */
function context(settings: SettingsConfig = {}) {
  return { settings };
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

describe('settings-only binding', () => {
  it('accepts the minimal settings context without rule id or options', () => {
    expect(
      resolveDeclarationConvention(context({ sh: { declarationConvention: fromSettings } })),
    ).toBe(fromSettings);
  });

  it('returns null when the shared setting is absent', () => {
    for (const settings of [
      {},
      { sh: {} },
      { other: { declarationConvention: fromSettings } },
      { sh: { declarationConvention: undefined } },
    ]) {
      expect(resolveDeclarationConvention(context(settings))).toBeNull();
    }
  });

  it('accepts a convention with the optional edit hook', () => {
    expect(
      resolveDeclarationConvention(context({ sh: { declarationConvention: commentPragma } })),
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
      resolveDeclarationConvention(context({ sh: { declarationConvention: value } })),
    );
    expect(error).not.toBeInstanceOf(TypeError);
    expect(error.message).toBe(
      `Invalid settings.sh.declarationConvention: ${expectedShape}, but got ${description}.`,
    );
  });

  it('rejects a present but non-function removeDeclaration hook', () => {
    const error = thrownBy(() =>
      resolveDeclarationConvention(
        context({
          sh: { declarationConvention: { declaredCommands: () => [], removeDeclaration: true } },
        }),
      ),
    );
    expect(error.message).toBe(
      'Invalid settings.sh.declarationConvention: its optional `removeDeclaration` hook must be a function when present, but got boolean.',
    );
  });
});

describe('through a real Linter', () => {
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

  it('a custom rule rejects a serializable old binding option through its schema', () => {
    expect(() => lintDeclarations(script, { optionConvention: 'jq' })).toThrow();
  });

  it('ESLint refuses a convention object passed as a rule option, because it clones rule options', () => {
    // ESLint flat config copies every rule's options with `structuredClone`,
    // which cannot copy functions. This is why the documented binding is
    // `settings.sh.declarationConvention`.
    const error = thrownBy(() => lintDeclarations(script, { optionConvention: commentPragma }));
    expect(error.message).toContain('could not be cloned');
  });
});
