/** Validates packed public packages as an external consumer at their Node and ESLint floors. */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [nodeFloor, eslintFloor, pluginPath, umbrellaPath] = process.argv.slice(2);
assert.equal(process.version, `v${nodeFloor}`);
const project = mkdtempSync(join(process.env.RUNNER_TEMP, 'eslint-sh-consumer-'));
writeFileSync(
  join(project, 'package.json'),
  JSON.stringify({
    name: 'eslint-sh-consumer-floor',
    version: '1.0.0',
    private: true,
    type: 'module',
    dependencies: {
      eslint: eslintFloor,
      '@eslint-sh/eslint-plugin': `file:${resolve(pluginPath)}`,
      'eslint-sh': `file:${resolve(umbrellaPath)}`,
    },
    overrides: { '@eslint-sh/eslint-plugin': '$@eslint-sh/eslint-plugin' },
  }),
);
execFileSync('npm', ['install', '--no-audit', '--no-fund'], { cwd: project, stdio: 'inherit' });
assert.equal(
  JSON.parse(readFileSync(join(project, 'node_modules/eslint/package.json'))).version,
  eslintFloor,
);
writeFileSync(join(project, 'dirty.sh'), '#!/usr/bin/env bash\necho hi\n');
writeFileSync(join(project, 'clean.sh'), '#!/usr/bin/env bash\nset -euo pipefail\necho hi\n');
for (const name of ['@eslint-sh/eslint-plugin', 'eslint-sh']) {
  writeFileSync(
    join(project, 'config.mjs'),
    `import sh from '${name}';\nexport default [{ ...sh.configs.recommended, files: ['**/*.sh'] }];\n`,
  );
  for (const [file, status, messages] of [
    [
      'dirty.sh',
      1,
      [
        {
          ruleId: 'sh/require-strict-mode',
          message:
            'Enable strict mode with `set -euo pipefail` within the first 5 statements; not enabled: errexit, nounset, pipefail.',
        },
      ],
    ],
    ['clean.sh', 0, []],
  ]) {
    const result = spawnSync(
      process.execPath,
      [
        join(project, 'node_modules/eslint/bin/eslint.js'),
        '--config',
        'config.mjs',
        '--format',
        'json',
        file,
      ],
      { cwd: project, encoding: 'utf8' },
    );
    assert.ifError(result.error);
    assert.equal(result.status, status, result.stderr);
    assert.deepEqual(
      JSON.parse(result.stdout)[0].messages.map(({ ruleId, message }) => ({ ruleId, message })),
      messages,
    );
  }
}
