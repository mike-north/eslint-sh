/** Command-name policy must not reinterpret shell command-string contents as chmod syntax. */
import { Linter } from 'eslint';
import sh from '@eslint-sh/eslint-plugin';
import { expect, it } from 'vitest';
import { noWorldWritableChmod } from '../src/no-world-writable-chmod.js';

it.each(['bash', 'sh', 'sudo bash'])('ignores chmod text embedded in %s', (shell) => {
  expect(
    new Linter().verify(
      `${shell} -c "chmod 777 x"`,
      {
        files: ['**/*.sh'],
        plugins: { sh, pack: { rules: { chmod: noWorldWritableChmod } } },
        language: 'sh/sh',
        rules: { 'pack/chmod': 'error' },
      },
      { filename: 'test.sh' },
    ),
  ).toEqual([]);
});

it('finds chmod after an absolute transparent wrapper', () => {
  expect(
    new Linter().verify(
      '/usr/bin/env chmod 777 x',
      {
        files: ['**/*.sh'],
        plugins: { sh, pack: { rules: { chmod: noWorldWritableChmod } } },
        language: 'sh/sh',
        rules: { 'pack/chmod': 'error' },
      },
      { filename: 'test.sh' },
    ),
  ).toMatchObject([{ messageId: 'worldWritable' }]);
});
