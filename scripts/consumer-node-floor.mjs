/**
 * Proves packed packages lint through their recommended configs at the Node and ESLint floors.
 * CI invokes this after switching from contributor Node to the lower published floor. It installs
 * outside the workspace because contributor tools require a narrower Node range. CI supplies
 * RUNNER_TEMP; local invocations fall back to the operating system temporary directory.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
if (args.length !== 4 || args.some((arg) => !arg)) {
  throw new Error(
    'Expected four arguments: Node floor, ESLint floor, plugin tarball directory, umbrella tarball directory',
  );
}
const [nodeFloor, eslintFloor, pluginDir, umbrellaDir] = args;
/** Each pack directory must contain exactly one artifact so the tested package is unambiguous. */
function tarball(directory) {
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true }).filter(
      (entry) => entry.isFile() && entry.name.endsWith('.tgz'),
    );
  } catch (error) {
    throw new Error(`Cannot read tarball directory ${directory}`, { cause: error });
  }
  if (entries.length !== 1)
    throw new Error(
      `Tarball directory ${directory} must contain exactly one .tgz file; found ${entries.length}`,
    );
  return resolve(directory, entries[0].name);
}
const pluginPath = tarball(pluginDir);
const umbrellaPath = tarball(umbrellaDir);
assert.equal(process.version, `v${nodeFloor}`);
const project = mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), 'eslint-sh-consumer-'));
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
try {
  execFileSync('npm', ['install', '--no-audit', '--no-fund'], {
    cwd: project,
    stdio: 'inherit',
    timeout: 120_000,
  });
} catch (error) {
  throw new Error('npm install for the consumer failed', { cause: error });
}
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
      { cwd: project, encoding: 'utf8', timeout: 20_000 },
    );
    if (result.error) throw new Error(`eslint ${name} ${file} failed`, { cause: result.error });
    assert.equal(result.status, status, `eslint ${name} ${file}: ${result.stderr}`);
    assert.deepEqual(
      JSON.parse(result.stdout)[0].messages.map(({ ruleId, message }) => ({ ruleId, message })),
      messages,
    );
  }
}
