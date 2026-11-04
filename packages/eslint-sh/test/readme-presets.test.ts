/**
 * Issue #198, criterion 4: the README's "Presets" configuration samples run as a consumer would run
 * them. The Usage quickstart and the Troubleshooting entries are covered by `readme-quickstart.test.ts`
 * and the plugin package's `troubleshooting-examples.test.ts`; the two config modules in the Presets
 * section were not executed by anything. Each is copied out of the README unchanged into a module
 * beside this package, so its `eslint-sh` and `eslint/config` imports resolve exactly as in a
 * consumer's project, and a separate Node process loads it and lints with it. Expected findings are
 * derived by hand from the rules' docs pages.
 *
 * @see ../README.md — the "Presets" section
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
/** Only the Presets section: the fences between its heading and the next one. */
const presets =
  readFileSync(join(packageDir, 'README.md'), 'utf8')
    .split('## Presets')[1]
    ?.split('## `languageOptions` reference')[0] ?? '';
/** The section's `js` fences, in document order: the files/extends sample, then the agent-authored one. */
const [filesFence = '', agentAuthoredFence = ''] = [
  ...presets.matchAll(/```js\n([\s\S]*?)\n```/g),
].map((match) => match[1]);

/** One finding reduced to the fields asserted on. */
interface Finding {
  readonly ruleId: string | null;
  readonly severity: number;
  readonly line: number;
  readonly column: number;
}

let exampleDir: string;

beforeAll(() => {
  exampleDir = mkdtempSync(join(packageDir, '.readme-presets-'));
  writeFileSync(join(exampleDir, 'files.config.mjs'), filesFence);
  writeFileSync(join(exampleDir, 'agent-authored.config.mjs'), agentAuthoredFence);
});

afterAll(() => {
  if (typeof exampleDir === 'string') {
    rmSync(exampleDir, { recursive: true, force: true });
  }
});

/** Loads a copied config module in a fresh Node process and lints `source` as `filename` with it. */
function lintWith(configFile: string, source: string, filename: string): Finding[] {
  const moduleUrl = pathToFileURL(join(exampleDir, configFile)).href;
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
  return JSON.parse(result.stdout) as Finding[];
}

describe('the README Presets samples (issue #198 criterion 4)', () => {
  it('found both js fences and each is a complete module', () => {
    expect(filesFence).toContain("from 'eslint-sh'");
    expect(agentAuthoredFence).toContain("import sh, { commentPragma } from 'eslint-sh'");
    for (const fence of [filesFence, agentAuthoredFence]) {
      expect(fence).toContain("import { defineConfig } from 'eslint/config'");
    }
  });

  it('lints a script and an extensionless bin script under the files/extends sample', () => {
    const expected = [
      { ruleId: 'sh/require-strict-mode', severity: 2, line: 1, column: 1 },
      { ruleId: 'sh/require-shebang', severity: 2, line: 1, column: 1 },
    ];
    expect(lintWith('files.config.mjs', 'echo ok\n', 'scripts/a.sh')).toEqual(expected);
    expect(lintWith('files.config.mjs', 'echo ok\n', 'bin/deploy')).toEqual(expected);
  }, 20_000);

  it('enforces the configured wrapper and bound convention in the agent-authored sample', () => {
    const script = '#!/usr/bin/env bash\n# uses: jq\nset -euo pipefail\ncurl -s https://x | jq .\n';
    expect(lintWith('agent-authored.config.mjs', script, 'scripts/a.sh')).toEqual([
      { ruleId: 'sh/no-undeclared-commands', severity: 2, line: 4, column: 1 },
      { ruleId: 'sh/require-network-wrapper', severity: 2, line: 4, column: 1 },
    ]);
  }, 20_000);

  it('accepts a declared command run through the configured wrapper', () => {
    const script =
      '#!/usr/bin/env bash\n# uses: curl jq with-retry\nset -euo pipefail\nwith-retry curl -s https://x | jq .\n';
    expect(lintWith('agent-authored.config.mjs', script, 'scripts/a.sh')).toEqual([]);
  }, 20_000);
});
