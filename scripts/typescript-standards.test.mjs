/** Regression contracts for repository-wide TypeScript policy, independent of package lint cwd. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ESLint } from 'eslint';
import ts from 'typescript';

const eslint = new ESLint();
const root = new URL('../', import.meta.url).pathname;

// Use an existing project member so type-aware linting exercises the actual repository config.
const filePath = `${root}packages/eslint-plugin/test/types/lint-view-nodes.fixture.ts`;
async function rulesFor(code) {
  const results = await eslint.lintText(code, { filePath });
  return results.flatMap((result) => result.messages.map((message) => message.ruleId));
}

test('disable directives require their own description and unused disables fail', async () => {
  assert.ok(
    (await rulesFor('// eslint-disable-next-line no-console\nconsole.log(1);')).includes(
      'eslint-comments/require-description',
    ),
  );
  assert.ok(
    !(
      await rulesFor(
        '// eslint-disable-next-line no-console -- Output is the behavior under test.\nconsole.log(1);',
      )
    ).includes('eslint-comments/require-description'),
  );
  const [result] = await eslint.lintText(
    '// eslint-disable-next-line no-console -- Unused suppression must fail.\nexport const value = 1;',
    { filePath },
  );
  assert.ok(
    result.messages.some(
      (message) =>
        message.severity === 2 && message.message.startsWith('Unused eslint-disable directive'),
    ),
  );
  const config = await eslint.calculateConfigForFile(filePath);
  assert.equal(config.rules['eslint-comments/no-unused-disable'][0], 2);
});

test('explicit any and unsafe operations are errors', async () => {
  const config = await eslint.calculateConfigForFile(filePath);
  for (const rule of [
    'no-explicit-any',
    'no-unsafe-argument',
    'no-unsafe-assignment',
    'no-unsafe-call',
    'no-unsafe-member-access',
    'no-unsafe-return',
    'no-unsafe-function-type',
    'no-unsafe-unary-minus',
  ]) {
    assert.equal(config.rules[`@typescript-eslint/${rule}`]?.[0], 2, rule);
  }
  assert.ok(
    (await rulesFor('export const value: any = 1;')).includes('@typescript-eslint/no-explicit-any'),
  );
});

test('unsafe any cannot flow through assignments, calls, properties, arguments, or returns', async () => {
  const found = await rulesFor(`
    const value = JSON.parse('null');
    value.run();
    export function result(): string { return value; }
    function take(_input: string): void {}
    take(value);
  `);
  for (const rule of ['assignment', 'call', 'member-access', 'argument', 'return']) {
    assert.ok(found.includes(`@typescript-eslint/no-unsafe-${rule}`), rule);
  }
});

test('every tracked TypeScript source is covered by strict lint and noImplicitAny', async () => {
  const { execFileSync } = await import('node:child_process');
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split(
    '\0',
  );
  for (const file of files.filter((name) => /\.(?:[cm]?ts|tsx)$/.test(name))) {
    assert.equal(await eslint.isPathIgnored(`${root}${file}`), false, file);
    const config = await eslint.calculateConfigForFile(`${root}${file}`);
    assert.equal(config.rules['@typescript-eslint/no-explicit-any'][0], 2, file);
    const configFile = ts.findConfigFile(
      `${root}${file.substring(0, file.lastIndexOf('/'))}`,
      ts.sys.fileExists,
    );
    assert.ok(configFile, file);
    const parsed = ts.getParsedCommandLineOfConfigFile(
      configFile,
      {},
      { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} },
    );
    assert.equal(parsed.options.noImplicitAny, true, file);
  }
});

test('every workspace API has committed reports and markdown generation wired into checks', () => {
  for (const folder of [
    'packages/eslint-plugin',
    'packages/eslint-sh',
    'packages/ast-services',
    'examples/third-party-pack',
    'examples/container-entrypoint-pack',
  ]) {
    const pkg = JSON.parse(readFileSync(`${root}${folder}/package.json`, 'utf8'));
    assert.match(pkg.scripts.check, /check:api-report/, folder);
    assert.match(pkg.scripts['check:api-report'], /api-extractor run/, folder);
    assert.ok(pkg.scripts['uplevel-api-reports'], folder);
    const reportName = folder.startsWith('examples/') ? pkg.name : folder.split('/').at(-1);
    assert.ok(readFileSync(`${root}${folder}/api-report/${reportName}.api.md`, 'utf8'));
    assert.ok(readFileSync(`${root}docs/${reportName}.md`, 'utf8'));
  }
});
