/**
 * Executes the canonical quickstart's config verbatim, including its public
 * package imports. A native Node process loads the extracted module against
 * the built packages, so documentation cannot pass by silently substituting a
 * different config or bypassing the umbrella export. Expected findings come
 * from the recommended rules' documented contracts.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/** Package-local temporary modules resolve the same public imports as the README. */
const packageDir = fileURLToPath(new URL('..', import.meta.url));
/** Only Usage supplies the quickstart; later troubleshooting examples are independent. */
const usage =
  readFileSync(join(packageDir, 'README.md'), 'utf8')
    .split('## Usage')[1]
    ?.split('## Presets')[0] ?? '';
/** The module is copied without rewriting imports or reconstructing config fields. */
const configFence = /```js\n([\s\S]*?)\n```/.exec(usage)?.[1] ?? '';
/** The documented shell example must satisfy the enabled rules, not merely parse. */
const shellFence = /```sh\n([\s\S]*?)\n```/.exec(usage)?.[1] ?? '';
/** Holds the extracted module only for this suite's lifetime. */
let exampleDir: string;

beforeAll(() => {
  exampleDir = mkdtempSync(join(packageDir, '.readme-quickstart-'));
  writeFileSync(join(exampleDir, 'eslint.config.mjs'), configFence);
});

afterAll(() => {
  // A failed directory allocation must not cause a second cleanup error.
  if (typeof exampleDir === 'string') {
    rmSync(exampleDir, { recursive: true, force: true });
  }
});

/** Lints through ESLint 10 with native package resolution and no ambient repo config. */
function lintExample(source: string, filename: string): unknown {
  const moduleUrl = pathToFileURL(join(exampleDir, 'eslint.config.mjs')).href;
  const result = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import config from ${JSON.stringify(moduleUrl)};
    import { Linter } from 'eslint';
    const messages = new Linter().verify(${JSON.stringify(source)}, config, { filename: ${JSON.stringify(filename)} });
    console.log(JSON.stringify(messages.map(({ ruleId, severity, line, column }) => ({ ruleId, severity, line, column }))));
  `,
    ],
    { cwd: packageDir, encoding: 'utf8', timeout: 15_000 },
  );
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout) as unknown;
}

describe('canonical quickstart (issue #102 criterion 1)', () => {
  it('extends recommended without manually supplying plugins or language', () => {
    expect(configFence).toMatch(/extends:\s*\[sh\.configs\.recommended\]/);
    expect(configFence).not.toMatch(/\b(?:plugins|language):/);
    expect(shellFence).toContain('#!/usr/bin/env bash');
    expect(shellFence).toContain('set -euo pipefail');
  });

  it.each(['scripts/example.sh', 'scripts/example.bash', 'bin/deploy'])(
    'lints the documented clean script at %s',
    (filename) => {
      expect(shellFence).not.toBe('');
      expect(lintExample(`${shellFence}\n`, filename)).toEqual([]);
    },
    20_000,
  );

  it('enforces the preset rules on a script missing its shebang and strict mode', () => {
    expect(lintExample('echo ok\n', 'bin/deploy')).toEqual([
      { ruleId: 'sh/require-strict-mode', severity: 2, line: 1, column: 1 },
      { ruleId: 'sh/require-shebang', severity: 2, line: 1, column: 1 },
    ]);
  }, 20_000);

  it('reports eval even when the script parses and has a valid prologue', () => {
    expect(
      lintExample('#!/usr/bin/env bash\nset -euo pipefail\neval "$1"\n', 'example.sh'),
    ).toEqual([{ ruleId: 'sh/no-eval', severity: 2, line: 3, column: 1 }]);
  }, 20_000);

  it('leaves JavaScript files with the JavaScript language', () => {
    // ESLint's default config includes .js files independently of our shell
    // globs; an unmatched extensionless script would instead get a warning.
    expect(lintExample('const value = { ok: true };\n', 'example.js')).toEqual([]);
  }, 20_000);
});
