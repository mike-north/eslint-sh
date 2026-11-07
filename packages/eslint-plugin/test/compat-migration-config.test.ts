/**
 * Migration guidance must describe ESLint's actual flat-config merge behavior.
 * A Bash floor inherited from a preset survives undefined overrides; switching
 * to POSIX requires selecting its preset without inheriting the Bash preset.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ESLint } from 'eslint';
import { defineConfig } from 'eslint/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import sh from '../src/index.js';

/** Only the migration section's runnable replacement config belongs to this contract. */
const migration =
  readFileSync(new URL('../docs/compat.md', import.meta.url), 'utf8')
    .split('### Migrating from `shellVersion`')[1]
    ?.split('\n## Presets')[0] ?? '';
const configModule = /```js\n([\s\S]*?)\n```/u.exec(migration)?.[1] ?? '';
const packageDir = fileURLToPath(new URL('..', import.meta.url));
let exampleDir: string;

beforeAll(() => {
  exampleDir = mkdtempSync(join(packageDir, '.compat-migration-'));
  writeFileSync(join(exampleDir, 'eslint.config.mjs'), configModule);
});

afterAll(() => {
  rmSync(exampleDir, { recursive: true, force: true });
});

describe('inherited Bash floor migration', () => {
  it.each([
    { name: 'a later POSIX dialect', portable: false, clearWithUndefined: false },
    { name: 'a later posix-portable preset', portable: true, clearWithUndefined: false },
    { name: 'a POSIX dialect with an undefined floor', portable: false, clearWithUndefined: true },
    { name: 'posix-portable with an undefined floor', portable: true, clearWithUndefined: true },
  ])('rejects $name after bash-3.2', async ({ portable, clearWithUndefined }) => {
    const eslint = new ESLint({
      overrideConfigFile: true,
      overrideConfig: defineConfig({
        files: ['**/*.sh'],
        extends: [sh.configs['bash-3.2'], ...(portable ? [sh.configs['posix-portable']] : [])],
        languageOptions: {
          ...(portable ? {} : { dialect: 'posix' }),
          ...(clearWithUndefined ? { minBashVersion: undefined } : {}),
        },
      }),
    });
    await expect(eslint.calculateConfigForFile('probe.sh')).rejects.toThrow(
      'languageOptions.minBashVersion: applies only to bash and bats; dialect is "posix". Remove minBashVersion or set dialect to "bash" or "bats"',
    );
  });

  it('documents a complete POSIX replacement config without the Bash preset', () => {
    expect(configModule).toContain("import { defineConfig } from 'eslint/config'");
    expect(configModule).toContain("import sh from '@eslint-sh/eslint-plugin'");
    expect(configModule).toContain("sh.configs['posix-portable']");
    expect(configModule).not.toContain("sh.configs['bash-3.2']");
  });

  it('loads the documented config unchanged and lints POSIX without an inherited floor', () => {
    const moduleUrl = pathToFileURL(join(exampleDir, 'eslint.config.mjs')).href;
    const result = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
          import config from ${JSON.stringify(moduleUrl)};
          import { ESLint } from 'eslint';
          const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: config });
          const effective = await eslint.calculateConfigForFile('probe.sh');
          const [result] = await eslint.lintText('#!/bin/sh\\nset -eu\\necho ok\\n', { filePath: 'probe.sh' });
          console.log(JSON.stringify({
            dialect: effective.languageOptions.dialect,
            hasBashFloor: Object.hasOwn(effective.languageOptions, 'minBashVersion'),
            messages: result.messages,
          }));
        `,
      ],
      { cwd: packageDir, encoding: 'utf8', timeout: 15_000 },
    );
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      dialect: 'posix',
      hasBashFloor: false,
      messages: [],
    });
  });
});
