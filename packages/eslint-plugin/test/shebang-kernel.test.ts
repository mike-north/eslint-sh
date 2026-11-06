/**
 * Shebang decisions for forms verified by direct executable invocation on Darwin and Linux.
 * A relative env is not PATH-resolved, and GNU env requires '=' for its long split option.
 */
import { describe, expect, it } from 'vitest';
import { shebangOptionChanges } from '../src/rules/set-options.js';
import { verifyShell } from './helpers.js';

describe('kernel shebang forms', () => {
  for (const shebang of ['#!env -S bash -eu', '#!/usr/bin/env --split-string bash -eu']) {
    it(`does not credit strict-mode options from ${shebang}`, () => {
      const text = `${shebang}\necho hi\n`;
      expect(shebangOptionChanges(text)).toEqual([]);
      expect(
        verifyShell(text, {
          settings: { sh: { strictModePrologue: { allowShebangOnly: true } } },
          rules: {
            'sh/require-shebang': 'error',
            'sh/require-strict-mode': ['error', { requiredOptions: ['errexit', 'nounset'] }],
          },
        }).map((message) => message.messageId),
      ).toEqual(['unrecognizedInterpreter', 'missingStrictMode']);
    });
  }

  it('credits GNU equals-form split-string shell flags', () => {
    expect(
      verifyShell('#!/usr/bin/env --split-string=bash -eu\necho hi\n', {
        settings: { sh: { strictModePrologue: { allowShebangOnly: true } } },
        rules: {
          'sh/require-shebang': 'error',
          'sh/require-strict-mode': ['error', { requiredOptions: ['errexit', 'nounset'] }],
        },
      }),
    ).toEqual([]);
  });

  it('credits the portable short split-string option', () => {
    expect(
      verifyShell('#!/usr/bin/env -S bash -eu\necho hi\n', {
        settings: { sh: { strictModePrologue: { allowShebangOnly: true } } },
        rules: {
          'sh/require-shebang': 'error',
          'sh/require-strict-mode': ['error', { requiredOptions: ['errexit', 'nounset'] }],
        },
      }),
    ).toEqual([]);
  });
});
