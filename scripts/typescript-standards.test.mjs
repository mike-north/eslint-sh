/** Regression contracts for repository-wide TypeScript policy, independent of package lint cwd. */
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { rimrafSync } from 'rimraf';
import { test } from 'node:test';
import { ESLint } from 'eslint';
import { ExtractorConfig } from '@microsoft/api-extractor';
import ts from 'typescript';

const root = new URL('../', import.meta.url).pathname;
// The workspace lint explicitly selects this config, including under tutorial config directories.
const eslint = new ESLint({ overrideConfigFile: `${root}eslint.config.js` });

// Use an existing project member so type-aware linting exercises the actual repository config.
const filePath = `${root}packages/eslint-plugin/test/types/lint-view-nodes.fixture.ts`;
async function rulesFor(code) {
  const results = await eslint.lintText(code, { filePath });
  return results.flatMap((result) => result.messages.map((message) => message.ruleId));
}

/** A private authored checkout lets real entrypoint controls change inputs without touching ours. */
function createStandardsFixture() {
  const fixture = mkdtempSync(join(tmpdir(), 'eslint-ts-policy-'));
  const files = execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    {
      cwd: root,
      encoding: 'utf8',
    },
  )
    .split('\0')
    .filter(Boolean);
  for (const file of files) {
    mkdirSync(dirname(join(fixture, file)), { recursive: true });
    cpSync(join(root, file), join(fixture, file));
  }
  for (const folder of [
    '',
    'packages/eslint-plugin',
    'packages/eslint-sh',
    'examples/third-party-pack',
    'examples/container-entrypoint-pack',
  ]) {
    symlinkSync(join(root, folder, 'node_modules'), join(fixture, folder, 'node_modules'));
    if (folder) symlinkSync(join(root, folder, 'dist'), join(fixture, folder, 'dist'));
  }
  for (const folder of ['packages/eslint-plugin']) {
    for (const name of ['configuration-message.ts', 'shell-dialect.ts']) {
      cpSync(join(root, folder, 'src', name), join(fixture, folder, 'src', name));
    }
  }
  execFileSync('git', ['init', '--quiet'], { cwd: fixture });
  execFileSync('git', ['add', '.'], { cwd: fixture });
  return fixture;
}

/** Child status and compiler output are evidence; an expected negative child is not a failed suite. */
function runStandardsControl(
  fixture,
  label,
  command = 'pnpm',
  args = ['--config.verify-deps-before-run=false', 'run', 'check:lint-ts'],
  cwd = fixture,
) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, FORCE_COLOR: '0', HUSKY: '0' },
    maxBuffer: 32 * 1024 * 1024,
  });
  assert.ifError(result.error);
  const output = `${result.stdout}${result.stderr}`;
  console.log(`${label}: command=${command} ${args.join(' ')} exit=${result.status}\n${output}`);
  return { status: result.status, output };
}

/** Query the installed compiler directly, independently of the checker under test. */
function compilerOracle(fixture, file, addedAfter = 0) {
  const fullPath = join(fixture, file);
  const config = ts.findConfigFile(dirname(fullPath), ts.sys.fileExists);
  const parsed = ts.getParsedCommandLineOfConfigFile(
    config,
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (diagnostic) =>
        assert.fail(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')),
    },
  );
  const original = ts.createProgram({
    rootNames: parsed.fileNames,
    options: parsed.options,
    projectReferences: parsed.projectReferences,
  });
  const analysis = ts.createProgram({
    rootNames: parsed.fileNames,
    options: { ...parsed.options, noEmit: true, allowJs: true, checkJs: false },
    projectReferences: parsed.projectReferences,
  });
  const source = analysis.getSourceFile(fullPath);
  const semantic = source
    ? analysis.getSemanticDiagnostics(source).filter((diagnostic) => diagnostic.start >= addedAfter)
    : [];
  const codes = (diagnostics) => diagnostics.map((diagnostic) => diagnostic.code);
  const outcome = {
    parse: codes(ts.getConfigFileParsingDiagnostics(parsed)),
    options: codes(original.getOptionsDiagnostics()),
    global: codes(original.getGlobalDiagnostics()),
    semantic: codes(semantic),
  };
  console.log(`compiler oracle ${file}: ${JSON.stringify(outcome)}`);
  return outcome;
}

test('focused policy preserves intentional semantic errors and rejects invalid configuration', async (context) => {
  const fixture = createStandardsFixture();
  const configFile = 'packages/eslint-plugin/test/tsconfig.json';
  const formatFile = 'packages/eslint-plugin/test/language-options.test.ts';
  const intentionalFile = 'packages/eslint-plugin/test/intentional-errors.test.ts';
  const config = readFileSync(join(fixture, configFile), 'utf8');
  const format = readFileSync(join(fixture, formatFile), 'utf8');
  const intentional = readFileSync(join(fixture, intentionalFile), 'utf8');
  const restore = () => {
    writeFileSync(join(fixture, configFile), config);
    writeFileSync(join(fixture, formatFile), format);
    writeFileSync(join(fixture, intentionalFile), intentional);
  };
  try {
    await context.test('runtime numeric invalid payload remains allowed with TS2345 only', () => {
      restore();
      writeFileSync(
        join(fixture, intentionalFile),
        `${intentional}\nit('rejects an invalid numeric language-options payload', () => {\n  let invalid;\n  invalid = 1;\n  invalid = 2;\n  expect(() => { validateShellLanguageOptions(invalid); }).toThrow(TypeError);\n});\n`,
      );
      assert.deepEqual(
        compilerOracle(fixture, intentionalFile, intentional.length).semantic,
        [2345],
      );
      const runtime = runStandardsControl(
        fixture,
        'numeric payload runtime',
        process.execPath,
        [
          join(root, 'node_modules/vitest/vitest.mjs'),
          'run',
          'test/intentional-errors.test.ts',
          '--maxWorkers=2',
        ],
        join(fixture, 'packages/eslint-plugin'),
      );
      assert.equal(runtime.status, 0, runtime.output);
      const lint = runStandardsControl(fixture, 'numeric payload ESLint', 'pnpm', [
        '--config.verify-deps-before-run=false',
        'exec',
        'eslint',
        '.',
      ]);
      assert.equal(lint.status, 0, lint.output);
      const result = runStandardsControl(fixture, 'numeric payload policy');
      assert.equal(result.status, 0, result.output);
    });
    await context.test('evolving assignment TS2322 remains outside the policy', () => {
      restore();
      // Two assignments preserve genuine evolving inference while satisfying prefer-const.
      writeFileSync(
        join(fixture, formatFile),
        `${format}\nlet value; value = 1; value = 2;\n/** @internal */\nexport const intentionallyWrong: string = value;\n`,
      );
      assert.deepEqual(compilerOracle(fixture, formatFile, format.length).semantic, [2322]);
      const lint = runStandardsControl(fixture, 'evolving assignment ESLint', 'pnpm', [
        '--config.verify-deps-before-run=false',
        'exec',
        'eslint',
        '.',
      ]);
      assert.equal(lint.status, 0, lint.output);
      const result = runStandardsControl(fixture, 'evolving assignment policy');
      assert.equal(result.status, 0, result.output);
    });
    await context.test('missing final config brace fails with TS1005', () => {
      restore();
      writeFileSync(join(fixture, configFile), config.trimEnd().slice(0, -1));
      assert.deepEqual(compilerOracle(fixture, formatFile).parse, [1005]);
      const result = runStandardsControl(fixture, 'config syntax policy');
      assert.equal(result.status, 1, result.output);
      assert.match(result.output, /TS1005/);
    });
    await context.test('invalid module resolution combination fails with TS5110', () => {
      restore();
      const invalid = JSON.parse(config);
      invalid.compilerOptions.module = 'ESNext';
      writeFileSync(join(fixture, configFile), JSON.stringify(invalid));
      assert.deepEqual(compilerOracle(fixture, formatFile).options, [5110]);
      const result = runStandardsControl(fixture, 'config combination policy');
      assert.equal(result.status, 1, result.output);
      assert.match(result.output, /TS5110/);
    });
    await context.test('missing configured types fails with TS2688', () => {
      restore();
      const invalid = JSON.parse(config);
      invalid.compilerOptions.types.push('narrowing-missing-types');
      writeFileSync(join(fixture, configFile), JSON.stringify(invalid));
      assert.deepEqual(compilerOracle(fixture, formatFile).options, [2688]);
      const result = runStandardsControl(fixture, 'missing configured types policy');
      assert.equal(result.status, 1, result.output);
      assert.match(result.output, /TS2688/);
    });
    await context.test('the original contextual callback still reports TS7024', () => {
      restore();
      const control = intentional.replace('(): undefined => undefined', '() => undefined');
      assert.notEqual(control, intentional);
      writeFileSync(join(fixture, intentionalFile), control);
      assert.ok(compilerOracle(fixture, intentionalFile).semantic.includes(7024));
      const result = runStandardsControl(fixture, 'contextual callback policy');
      assert.equal(result.status, 1, result.output);
      assert.match(result.output, /error TS7024:/);
    });
  } finally {
    rimrafSync(fixture);
  }
});

test('focused checker uses actual compiler families and validates configuration before overrides', async (context) => {
  const fixture = mkdtempSync(join(tmpdir(), 'eslint-ts-family-'));
  const config = {
    extends: './tsconfig.base.json',
    compilerOptions: {
      rootDir: 'test',
      noEmit: true,
      composite: false,
      declaration: false,
      declarationMap: false,
      types: [],
    },
    include: ['test'],
  };
  try {
    mkdirSync(join(fixture, 'scripts'));
    mkdirSync(join(fixture, 'test'));
    symlinkSync(join(root, 'node_modules'), join(fixture, 'node_modules'));
    writeFileSync(join(fixture, '.gitignore'), 'node_modules/\n');
    writeFileSync(join(fixture, 'package.json'), '{"private":true,"type":"module"}\n');
    cpSync(join(root, 'tsconfig.base.json'), join(fixture, 'tsconfig.base.json'));
    for (const name of ['check-no-implicit-any.mjs', 'implicit-any-policy.mjs']) {
      cpSync(join(root, 'scripts', name), join(fixture, 'scripts', name));
    }
    execFileSync('git', ['init', '--quiet'], { cwd: fixture });
    const check = (label, source, mutateConfig = () => {}) => {
      const options = structuredClone(config);
      mutateConfig(options);
      writeFileSync(join(fixture, 'tsconfig.json'), JSON.stringify(options));
      writeFileSync(join(fixture, 'test/control.ts'), source);
      const oracle = compilerOracle(fixture, 'test/control.ts');
      const result = runStandardsControl(fixture, label, process.execPath, [
        'scripts/check-no-implicit-any.mjs',
      ]);
      return { ...result, oracle };
    };
    await context.test(
      'compiler errors cover annotation, recursive, signature, index and yield families',
      () => {
        const result = check(
          'compiler family policy',
          `
export function parameter(_x): number { return 1; }
export function binding({x}) { return x; }
export function rest(...args) { return args.length; }
export class Member { value; }
const pending = []; export const unresolvedArray = pending;
export function indexed(input: {}) { return input['missing']; }
export type Signature = (string) => void;
export interface Callable { (); }
export interface Constructable { new (); }
export const recursiveInitializer = recursiveInitializer;
export const recursiveFunction = () => recursiveFunction();
export function* generator() { const result = yield 1; return result; }
`,
        );
        assert.equal(result.status, 1, result.output);
        for (const code of [
          7006, 7031, 7019, 7008, 7034, 7005, 7053, 7051, 7020, 7013, 7022, 7023, 7057,
        ]) {
          assert.ok(result.oracle.semantic.includes(code), `compiler must actually emit TS${code}`);
          assert.match(result.output, new RegExp(`error TS${code}:`));
        }
        assert.ok(result.oracle.semantic.includes(2448));
        assert.doesNotMatch(result.output, /error TS2448:/);
      },
    );
    await context.test(
      'local real JS inference preserves an ordinary wrong-assignment diagnostic',
      () => {
        writeFileSync(join(fixture, 'test/real-js.mjs'), 'export const realValue = 42;\n');
        const result = check(
          'real JS inference policy',
          "import { realValue } from './real-js.mjs';\nexport const value: string = realValue;\n",
        );
        assert.deepEqual(result.oracle.semantic, [2322]);
        assert.equal(result.status, 0, result.output);
      },
    );
    await context.test('ordinary untyped package imports still fail with TS7016', () => {
      // This nested dependency is owned by the fixture, never the linked installed tree.
      const dependency = join(fixture, 'test/node_modules/narrowing-untyped');
      mkdirSync(dependency, { recursive: true });
      writeFileSync(join(dependency, 'package.json'), '{"type":"module","main":"index.js"}');
      writeFileSync(join(dependency, 'index.js'), 'export const value = 42;\n');
      const result = check(
        'untyped dependency policy',
        "import { value } from 'narrowing-untyped';\nexport { value };\n",
      );
      assert.deepEqual(result.oracle.semantic, [7016]);
      assert.equal(result.status, 1, result.output);
      assert.match(result.output, /error TS7016:/);
    });
    await context.test('original checkJs conflict cannot be hidden by analysis overrides', () => {
      const result = check('original options policy', 'export const value = 1;\n', (c) =>
        Object.assign(c.compilerOptions, { allowJs: false, checkJs: true }),
      );
      // The compiler can attach this conflict to both option declarations; its
      // identity and rejection matter, rather than the number of reported spans.
      assert.deepEqual([...new Set(result.oracle.options)], [5052]);
      assert.equal(result.status, 1, result.output);
      assert.match(result.output, /error TS5052:/);
    });
    await context.test('missing globals fail independently of options diagnostics', () => {
      const result = check('global types policy', 'export const value = 1;\n', (c) => {
        c.compilerOptions.lib = [];
      });
      assert.deepEqual(result.oracle.options, []);
      assert.ok(result.oracle.global.includes(2318));
      assert.equal(result.status, 1, result.output);
      assert.match(result.output, /error TS2318:/);
    });
    await context.test('coverage cannot be certified with noCheck or relaxed noImplicitAny', () => {
      for (const [option, message] of [
        ['noCheck', /noCheck/],
        ['noImplicitAny', /must enable strict and noImplicitAny/],
      ]) {
        const result = check(
          option,
          'export function control(_input): number { return 1; }\n',
          (c) => {
            c.compilerOptions[option] = option === 'noCheck';
          },
        );
        assert.equal(result.status, 1, result.output);
        assert.match(result.output, message);
      }
    });
    await context.test('unknown options, excluded members and authored syntax fail', () => {
      const unknown = check('unknown option', 'export const value = 1;\n', (c) => {
        c.compilerOptions.noImplicitAnyOops = true;
      });
      assert.equal(unknown.status, 1, unknown.output);
      assert.match(unknown.output, /Unknown compiler option/);
      writeFileSync(join(fixture, 'test/member.ts'), 'export const member = 1;\n');
      const excluded = check('excluded authored member', 'export const value = 1;\n', (c) => {
        c.exclude = ['test/control.ts'];
      });
      assert.equal(excluded.status, 1, excluded.output);
      assert.match(excluded.output, /control\.ts is excluded/);
      rimrafSync(join(fixture, 'test/member.ts'));
      const syntax = check('authored syntax', 'export const broken = ;\n');
      assert.equal(syntax.status, 1, syntax.output);
      assert.match(syntax.output, /error TS1109:/);
    });
    await context.test('a valid described negative type contract remains allowed', () => {
      const result = check(
        'negative contract policy',
        '// @ts-expect-error -- Missing parameter type is the intended negative contract.\nexport function control(_input): number { return 1; }\n',
      );
      assert.deepEqual(result.oracle.semantic, []);
      assert.equal(result.status, 0, result.output);
    });
  } finally {
    rimrafSync(fixture);
  }
});

test('compiler-family support requires an audited version and top-level Error diagnostics', async () => {
  const { assertSupportedCompilerVersion, isImplicitAnyDiagnostic } =
    await import('./implicit-any-policy.mjs');
  assert.doesNotThrow(() => assertSupportedCompilerVersion(ts.version));
  assert.throws(
    () => assertSupportedCompilerVersion('6.0.4'),
    /audit.*definitions.*emission sites.*behavioral controls/s,
  );
  assert.equal(
    isImplicitAnyDiagnostic({ code: 7051, category: ts.DiagnosticCategory.Error }),
    true,
  );
  assert.equal(
    isImplicitAnyDiagnostic({ code: 7051, category: ts.DiagnosticCategory.Suggestion }),
    false,
  );
  assert.equal(
    isImplicitAnyDiagnostic({
      code: 2345,
      category: ts.DiagnosticCategory.Error,
      relatedInformation: [{ code: 7006 }],
    }),
    false,
  );
});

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
    for (const folder of ['packages/eslint-plugin']) {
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
    assert.match(clean.output, new RegExp(`${authoredCount} authored files in 11 projects`));
    // The published interop declaration has its own strict authored-types project.
    assert.match(
      clean.output,
      /^packages\/eslint-plugin\/types\/tsconfig\.json: checked 1 authored files$/m,
    );

    const controlFile = 'packages/eslint-plugin/test/language-options.test.ts';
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
    for (const extension of ['ts', 'tsx', 'mts', 'cts']) {
      writeFileSync(
        join(fixture, 'packages/eslint-plugin/test', `implicit-control-${extension}.${extension}`),
        '/** @internal */\nexport function extensionControl(_input): number { return 1; }\n',
      );
    }
    const { status, output } = runCheck();
    console.log(`implicit-any control check exit=${status}`);
    console.log(output);
    assert.notEqual(status, 0, output);
    assert.match(output, /language-options\.test\.ts.*TS7006/s, output);
    assert.match(output, /Parameter '_input' implicitly has an 'any' type\./, output);
    for (const file of projectControls) {
      assert.ok(
        output.split('\n').some((line) => line.includes(file) && line.includes('TS7006')),
        file,
      );
    }
    for (const extension of ['ts', 'tsx', 'mts', 'cts']) {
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

test('workspace and package lint entry points apply strict policy to tutorial TypeScript', () => {
  const fixture = createStandardsFixture();
  const file = 'packages/eslint-plugin/docs/examples/no-listed-commands-rule.ts';
  try {
    writeFileSync(
      join(fixture, file),
      `${readFileSync(join(fixture, file), 'utf8')}\nexport const policyControl: any = 1;\n`,
    );
    for (const cwd of [fixture, join(fixture, 'packages/eslint-plugin')]) {
      const result = runStandardsControl(
        fixture,
        'tutorial strict lint control',
        'pnpm',
        ['--config.verify-deps-before-run=false', 'run', 'check:lint-ts'],
        cwd,
      );
      assert.notEqual(result.status, 0);
      assert.match(result.output, /@typescript-eslint\/no-explicit-any/);
    }
  } finally {
    rimrafSync(fixture);
  }
});

test('every workspace API has committed reports and markdown generation wired into checks', () => {
  for (const folder of [
    'packages/eslint-plugin',
    'packages/eslint-sh',
    'examples/third-party-pack',
    'examples/container-entrypoint-pack',
  ]) {
    const pkg = JSON.parse(readFileSync(`${root}${folder}/package.json`, 'utf8'));
    assert.match(pkg.scripts.check, /check:api-report/, folder);
    assert.match(pkg.scripts['check:api-report'], /api-extractor run/, folder);
    assert.ok(pkg.scripts['uplevel-api-reports'], folder);
    const reportName = folder.startsWith('examples/') ? pkg.name : folder.split('/').at(-1);
    assert.ok(readFileSync(`${root}${folder}/api-report/${reportName}.api.md`, 'utf8'));
    assert.ok(readFileSync(`${root}docs/api/${reportName}.md`, 'utf8'));
  }
});

test('an export without a release tag, or an internal one without an underscore, is an error', async () => {
  for (const folder of [
    'packages/eslint-plugin',
    'packages/eslint-sh',
    'examples/third-party-pack',
    'examples/container-entrypoint-pack',
  ]) {
    const { messages } = ExtractorConfig.loadFile(`${root}${folder}/api-extractor.json`);
    for (const id of ['ae-missing-release-tag', 'ae-internal-missing-underscore']) {
      assert.equal(messages?.extractorMessageReporting?.[id]?.logLevel, 'error', `${folder} ${id}`);
    }
  }
  const [result] = await eslint.lintText(
    '/** An export that states no release tag. */\nexport const value = 1;\n',
    {
      filePath: `${root}packages/eslint-sh/src/index.ts`,
    },
  );
  const found = result.messages.find(
    (message) => message.ruleId === '@api-extractor-tools/missing-release-tag',
  );
  assert.equal(found?.severity, 2);
});
