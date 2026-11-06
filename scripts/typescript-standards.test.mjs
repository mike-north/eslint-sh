/** Regression contracts for repository-wide TypeScript policy, independent of package lint cwd. */
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { rimrafSync } from 'rimraf';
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

test('the real standards check executes implicit-any diagnostics across projects and extensions', () => {
  // Copy authored inputs so negative controls never modify the working checkout or its index.
  const fixture = mkdtempSync(join(tmpdir(), 'eslint-ts-standards-'));
  try {
    const files = execFileSync(
      'git',
      ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
      { cwd: root, encoding: 'utf8' },
    )
      .split('\0')
      .filter(Boolean);
    for (const file of files) {
      mkdirSync(dirname(join(fixture, file)), { recursive: true });
      cpSync(join(root, file), join(fixture, file));
    }
    // The checkout's built dependencies are read-only inputs, matching the real check ordering.
    for (const folder of [
      '',
      'packages/ast-services',
      'packages/eslint-plugin',
      'packages/eslint-sh',
      'examples/third-party-pack',
      'examples/container-entrypoint-pack',
    ]) {
      symlinkSync(join(root, folder, 'node_modules'), join(fixture, folder, 'node_modules'));
      if (folder) {
        symlinkSync(join(root, folder, 'dist'), join(fixture, folder, 'dist'));
      }
    }
    for (const folder of ['packages/ast-services', 'packages/eslint-plugin']) {
      for (const name of ['configuration-message.ts', 'shell-dialect.ts']) {
        cpSync(join(root, folder, 'src', name), join(fixture, folder, 'src', name));
      }
    }
    execFileSync('git', ['init', '--quiet'], { cwd: fixture });
    execFileSync('git', ['add', '.'], { cwd: fixture });
    const runCheck = () => {
      const result = spawnSync(
        'pnpm',
        ['--config.verify-deps-before-run=false', 'run', 'check:lint-ts'],
        {
          cwd: fixture,
          encoding: 'utf8',
          env: { ...process.env, FORCE_COLOR: '0', HUSKY: '0' },
          maxBuffer: 16 * 1024 * 1024,
        },
      );
      assert.ifError(result.error);
      return { status: result.status, output: `${result.stdout}${result.stderr}` };
    };
    const clean = runCheck();
    console.log(`unmodified authored inventory check exit=${clean.status}`);
    console.log(clean.output);
    assert.equal(clean.status, 0, clean.output);
    const authoredCount = files.filter((file) => /\.(?:[cm]?ts|tsx)$/.test(file)).length;
    assert.match(clean.output, new RegExp(`${authoredCount} authored files in 12 projects`));

    const controlFile = 'packages/ast-services/test/format.test.ts';
    writeFileSync(
      join(fixture, controlFile),
      `${readFileSync(join(fixture, controlFile), 'utf8')}\n/** @internal */\nexport function implicitAnyControl(_input): number { return 1; }\n`,
    );
    // Independent representatives cover source, test, tutorial and shared leaf projects.
    const projectControls = [
      'examples/container-entrypoint-pack/src/index.ts',
      'examples/container-entrypoint-pack/test/public-api-only.test.ts',
      'examples/third-party-pack/src/index.ts',
      'examples/third-party-pack/test/public-api-only.test.ts',
      'packages/ast-services/src/index.ts',
      controlFile,
      'packages/eslint-plugin/docs/examples/no-listed-commands-rule.ts',
      'packages/eslint-plugin/src/index.ts',
      'packages/eslint-plugin/test/intentional-errors.test.ts',
      'packages/eslint-sh/src/index.ts',
      'packages/eslint-sh/test/index.test.ts',
      'shared/shell-dialect.ts',
    ];
    for (const file of projectControls.filter((file) => file !== controlFile)) {
      writeFileSync(
        join(fixture, file),
        `${readFileSync(join(fixture, file), 'utf8')}\n/** @internal */\nexport function implicitAnyControl(_input): number { return 1; }\n`,
      );
    }
    // Distinct basenames prevent TypeScript's extension priority from hiding TSX members.
    for (const extension of ['tsx', 'mts', 'cts']) {
      writeFileSync(
        join(fixture, 'packages/ast-services/test', `implicit-control-${extension}.${extension}`),
        '/** @internal */\nexport function extensionControl(_input): number { return 1; }\n',
      );
    }
    const { status, output } = runCheck();
    console.log(`implicit-any control check exit=${status}`);
    console.log(output);
    assert.notEqual(status, 0, output);
    assert.match(output, /format\.test\.ts.*TS7006/s, output);
    assert.match(output, /Parameter '_input' implicitly has an 'any' type\./, output);
    for (const file of projectControls) {
      assert.ok(
        output.split('\n').some((line) => line.includes(file) && line.includes('TS7006')),
        file,
      );
    }
    for (const extension of ['tsx', 'mts', 'cts']) {
      assert.match(output, new RegExp(`implicit-control-${extension}\\.${extension}.*TS7006`));
    }
  } finally {
    rimrafSync(fixture);
  }
});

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
