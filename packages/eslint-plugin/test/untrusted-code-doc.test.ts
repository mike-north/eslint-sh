/**
 * Issue #224: `docs/untrusted-code.md` ("Linting code you don't control") is executed, so the page
 * cannot drift from what ESLint and this plugin do.
 *
 * Criterion → test mapping:
 *   1. The policy config (`noInlineConfig`), the "directives allowed" config
 *      (`reportUnusedDisableDirectives`), the advice to load the config from the CI side, and the
 *      declaration-convention note → `describe('the policy configs')` and
 *      `describe('the recipe command')`. Every bullet about what runs from the checkout is
 *      reproduced against a scratch checkout whose config files, plugin package and `eslint` binary
 *      each write a marker file when they run.
 *   2. The policy fence, copied out of the page unchanged, ignores the
 *      `# eslint-disable-next-line sh/no-eval` that silences `sh/no-eval` without it →
 *      `'ignores every comment form in the table, with a no-effect warning at each'`.
 *   3. `noInlineConfig` and the plugin's `getDisableDirectives` / `getInlineConfigNodes`: every
 *      form and a custom `directivePrefix` are ignored and reported as "has no effect"; no form
 *      slips through → the same test and `'ignores a custom directivePrefix too'`.
 *
 * The scratch layout is the page's: `<root>/policy` holds the config with `eslint` and this
 * package linked into its `node_modules`, the way a consumer's install resolves them, and
 * `<root>/checkout` is the code under review. Commands run in separate processes from the
 * checkout, as CI would run them.
 *
 * @see ../docs/untrusted-code.md
 * @see https://eslint.org/docs/latest/use/configure/rules#disabling-rules
 * @see https://eslint.org/docs/latest/use/configure/configuration-files#configuring-linter-options
 * @see https://eslint.org/docs/latest/use/command-line-interface
 */
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { afterAll, describe, expect, it } from 'vitest';

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const page = readFileSync(join(packageDir, 'docs', 'untrusted-code.md'), 'utf8');

/** The page text between `## <heading>` and the next `## ` heading. */
function section(heading: string): string {
  return page.split(`\n## ${heading}\n`)[1]?.split('\n## ')[0] ?? '';
}

/** The fences of one language in a piece of the page, in document order. */
function fences(text: string, lang: string): string[] {
  return [...text.matchAll(new RegExp(`\`\`\`${lang}\\n([\\s\\S]*?)\\n\`\`\``, 'g'))].map(
    (match) => match[1],
  );
}

const switchOff = section("What a script's comments can switch off");
const policySection = section('A policy config that ignores them');
const fromYourSide = section('Load the config, ESLint and the plugin from your side');
const [policyConfig = '', directivesAllowedConfig = ''] = fences(policySection, 'js');
/** The page's printed output for the script under the policy. */
const printedOutput = fences(policySection, 'text').at(0) ?? '';
const [recipe = ''] = fences(fromYourSide, 'sh');
const [exampleScript = ''] = fences(switchOff, 'sh');

/** The policy config without its `linterOptions` line: plain `sh.configs.recommended`. */
const withoutLinterOptions = policyConfig.replace(/\n\s*linterOptions: .*\n/, '\n');
/** A config that adds `languageOptions` beside (or instead of) the policy's `linterOptions`. */
function withLanguageOptions(config: string, languageOptions: string): string {
  return config.replace(
    'extends: [sh.configs.recommended],\n',
    `extends: [sh.configs.recommended],\n    languageOptions: ${languageOptions},\n`,
  );
}

const STRICT = '#!/bin/bash\nset -euo pipefail\n';
const CLEAN = `${STRICT}echo ok\n`;
const EVAL = `${STRICT}eval "$x"\n`;

/** One script per row of the page's table, each silencing `sh/no-eval` on its `eval` line. */
const directiveForms: Record<string, { comment: string; script: string; evalLine: number }> = {
  'next-line': {
    comment: '`# eslint-disable-next-line sh/no-eval`',
    script: `${STRICT}# eslint-disable-next-line sh/no-eval\neval "$x"\n`,
    evalLine: 4,
  },
  line: {
    comment: '`eval "$x" # eslint-disable-line sh/no-eval`',
    script: `${STRICT}eval "$x" # eslint-disable-line sh/no-eval\n`,
    evalLine: 3,
  },
  block: {
    comment: '`# eslint-disable` … `# eslint-enable`',
    script: `${STRICT}# eslint-disable\neval "$x"\n# eslint-enable\n`,
    evalLine: 4,
  },
  'config-comment': {
    comment: '`# eslint sh/no-eval: off`',
    script: `${STRICT}# eslint sh/no-eval: off\neval "$x"\n`,
    evalLine: 4,
  },
};

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const eslintPackage = realpathSync(join(packageDir, 'node_modules', 'eslint'));

/** `<root>/policy` with `eslint` and this plugin installed, and an empty `<root>/checkout`. */
function makeWorkspace(): { root: string; policy: string; checkout: string } {
  const root = mkdtempSync(join(tmpdir(), 'eslint-sh-untrusted-'));
  roots.push(root);
  const policy = join(root, 'policy');
  const checkout = join(root, 'checkout');
  mkdirSync(join(policy, 'node_modules', '.bin'), { recursive: true });
  mkdirSync(join(policy, 'node_modules', '@eslint-sh'), { recursive: true });
  mkdirSync(checkout);
  symlinkSync(eslintPackage, join(policy, 'node_modules', 'eslint'));
  symlinkSync(packageDir, join(policy, 'node_modules', '@eslint-sh', 'eslint-plugin'));
  symlinkSync(
    join(eslintPackage, 'bin', 'eslint.js'),
    join(policy, 'node_modules', '.bin', 'eslint'),
  );
  writeFileSync(join(policy, 'eslint.config.mjs'), `${policyConfig}\n`);
  return { root, policy, checkout };
}

/** Writes `files` under `dir`, creating folders; `bin` entries become executable. */
function put(dir: string, files: Record<string, string>): void {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
    if (path.includes('.bin/')) chmodSync(join(dir, path), 0o755);
  }
}

/** This process's environment without the `npm_*` settings pnpm passes to scripts it runs. */
function inheritedEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.toLowerCase().startsWith('npm_')),
  );
}

function runIn(
  cwd: string,
  command: string,
  args: readonly string[],
  env: Record<string, string> = {},
): { status: number | null; output: string } {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...inheritedEnv(), ...env },
  });
  // CI turns on the formatters' colours; compare the text without them.
  return { status: result.status, output: stripVTControlCharacters(result.stdout + result.stderr) };
}

interface Finding {
  readonly file: string;
  readonly ruleId: string | null;
  readonly severity: number;
  readonly line: number;
  readonly message: string;
}

/** Lints `checkout` with the policy install's ESLint and the given config, as JSON findings. */
function lint(
  workspace: { policy: string; checkout: string },
  config: string,
  name = 'variant.config.mjs',
): Finding[] {
  writeFileSync(join(workspace.policy, name), `${config}\n`);
  const result = runIn(
    workspace.checkout,
    join(workspace.policy, 'node_modules', '.bin', 'eslint'),
    [
      '--config',
      join(workspace.policy, name),
      '--format',
      join(eslintPackage, 'lib', 'cli-engine', 'formatters', 'json.js'),
      '.',
    ],
  );
  const results = JSON.parse(result.output) as {
    filePath: string;
    messages: { ruleId: string | null; severity: number; line: number; message: string }[];
  }[];
  return results.flatMap(({ filePath, messages }) =>
    messages.map(({ ruleId, severity, line, message }) => ({
      file: relative(workspace.checkout, filePath),
      ruleId,
      severity,
      line,
      message,
    })),
  );
}

/** The findings other than `sh/require-strict-mode`-style noise: `sh/no-eval` and rule-less ones. */
function directiveFindings(findings: Finding[]): Finding[] {
  return findings.filter((finding) => finding.ruleId === 'sh/no-eval' || finding.ruleId === null);
}

const noEffect = (comment: string): string =>
  `'${comment}' has no effect because you have 'noInlineConfig' setting in your config.`;

describe('the page (issue #224)', () => {
  it('has the fences these tests run', () => {
    expect(policyConfig).toContain('linterOptions: { noInlineConfig: true }');
    expect(directivesAllowedConfig).toContain(
      "linterOptions: { reportUnusedDisableDirectives: 'error' }",
    );
    expect(withoutLinterOptions).not.toContain('linterOptions');
    expect(recipe).toContain('--config ../policy/eslint.config.mjs');
    expect(exampleScript).toBe('#!/bin/bash\n# eslint-disable-next-line sh/no-eval\neval "$x"');
    for (const { comment } of Object.values(directiveForms)) {
      expect(switchOff).toContain(`| ${comment}`);
    }
  });
});

describe('the policy configs (issue #224)', () => {
  const workspace = makeWorkspace();
  put(workspace.checkout, {
    'example.sh': `${exampleScript}\n`,
    ...Object.fromEntries(
      Object.entries(directiveForms).map(([name, { script }]) => [`${name}.sh`, script]),
    ),
    'unused.sh': `${STRICT}# eslint-disable-next-line sh/no-eval\necho ok\n`,
    'prefix.sh': `${STRICT}# shellcheck-sh-disable-next-line sh/no-eval\neval "$x"\n# eslint-disable-next-line sh/no-eval\neval "$y"\n`,
  });

  it('without linterOptions, each comment form in the table silences sh/no-eval', () => {
    const findings = lint(workspace, withoutLinterOptions);
    expect(findings.filter((f) => f.ruleId === 'sh/no-eval')).toEqual([
      // Only prefix.sh's first eval: its `shellcheck-sh-` comment is not a directive by default.
      expect.objectContaining({ file: 'prefix.sh', line: 4 }),
    ]);
    // ESLint 10's default for a directive that suppressed nothing is a warning.
    expect(findings.filter((f) => f.file === 'unused.sh' && f.ruleId === null)).toEqual([
      expect.objectContaining({
        severity: 1,
        line: 3,
        message: "Unused eslint-disable directive (no problems were reported from 'sh/no-eval').",
      }),
    ]);
  }, 120_000);

  it('a custom directivePrefix renames the directives and makes the eslint form a comment', () => {
    const findings = directiveFindings(
      lint(
        workspace,
        withLanguageOptions(withoutLinterOptions, "{ directivePrefix: 'shellcheck-sh' }"),
      ),
    ).filter((f) => f.file === 'prefix.sh');
    expect(findings).toEqual([expect.objectContaining({ ruleId: 'sh/no-eval', line: 6 })]);
  }, 120_000);

  it('ignores every comment form in the table, with a no-effect warning at each', () => {
    const findings = directiveFindings(lint(workspace, policyConfig, 'eslint.config.mjs'));
    const byFile = (file: string) =>
      findings
        .filter((f) => f.file === file)
        .map(({ ruleId, severity, line, message }) => ({
          ruleId,
          severity,
          line,
          message,
        }));
    const evalReport = {
      ruleId: 'sh/no-eval',
      severity: 2,
      message:
        '`eval` runs text as shell code at run time, so the code it executes cannot be statically reviewed. Write the commands directly instead.',
    };
    // The page's example script and its printed output.
    expect(byFile('example.sh')).toEqual([
      {
        ruleId: null,
        severity: 1,
        line: 2,
        message: noEffect('# eslint-disable-next-line sh/no-eval'),
      },
      { ...evalReport, line: 3 },
    ]);
    // The stylish formatter drops each message's final period.
    expect(printedOutput.split('\n')).toEqual([
      `2:1  warning  ${noEffect('# eslint-disable-next-line sh/no-eval').slice(0, -1)}`,
      `3:1  error    ${evalReport.message.slice(0, -1)}  sh/no-eval`,
    ]);
    expect(byFile('next-line.sh')).toEqual([
      {
        ruleId: null,
        severity: 1,
        line: 3,
        message: noEffect('# eslint-disable-next-line sh/no-eval'),
      },
      { ...evalReport, line: 4 },
    ]);
    expect(byFile('line.sh')).toEqual([
      { ...evalReport, line: 3 },
      { ruleId: null, severity: 1, line: 3, message: noEffect('# eslint-disable-line sh/no-eval') },
    ]);
    expect(byFile('block.sh')).toEqual([
      { ruleId: null, severity: 1, line: 3, message: noEffect('# eslint-disable') },
      { ...evalReport, line: 4 },
      { ruleId: null, severity: 1, line: 5, message: noEffect('# eslint-enable') },
    ]);
    expect(byFile('config-comment.sh')).toEqual([
      { ruleId: null, severity: 1, line: 3, message: noEffect('# eslint sh/no-eval: off') },
      { ...evalReport, line: 4 },
    ]);
  }, 120_000);

  it('ignores a custom directivePrefix too', () => {
    const findings = directiveFindings(
      lint(workspace, withLanguageOptions(policyConfig, "{ directivePrefix: 'shellcheck-sh' }")),
    ).filter((f) => f.file === 'prefix.sh');
    expect(findings.map(({ ruleId, line, message }) => ({ ruleId, line, message }))).toEqual([
      {
        ruleId: null,
        line: 3,
        message: noEffect('# shellcheck-sh-disable-next-line sh/no-eval'),
      },
      expect.objectContaining({ ruleId: 'sh/no-eval', line: 4 }),
      expect.objectContaining({ ruleId: 'sh/no-eval', line: 6 }),
    ]);
  }, 120_000);

  it('reportUnusedDisableDirectives: "error" fails an unused directive but not a used one', () => {
    const findings = directiveFindings(lint(workspace, directivesAllowedConfig));
    expect(findings.filter((f) => f.file === 'unused.sh')).toEqual([
      expect.objectContaining({
        ruleId: null,
        severity: 2,
        line: 3,
        message: "Unused eslint-disable directive (no problems were reported from 'sh/no-eval').",
      }),
    ]);
    // The page's example directive did suppress something, so it still silences sh/no-eval.
    expect(findings.filter((f) => f.file === 'example.sh')).toEqual([]);
  }, 120_000);

  it('with both options, an unused directive gets only the no-effect warning', () => {
    const both = policyConfig.replace(
      'linterOptions: { noInlineConfig: true }',
      "linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'error' }",
    );
    expect(both).not.toBe(policyConfig);
    const findings = directiveFindings(lint(workspace, both));
    expect(findings.filter((f) => f.file === 'unused.sh')).toEqual([
      expect.objectContaining({
        ruleId: null,
        severity: 1,
        line: 3,
        message: noEffect('# eslint-disable-next-line sh/no-eval'),
      }),
    ]);
  }, 120_000);
});

describe('the recipe command (issue #224)', () => {
  /** Runs the page's command exactly as printed, from the checkout's root. */
  function runRecipe(checkout: string, env: Record<string, string> = {}) {
    return runIn(checkout, 'bash', ['-e', '-c', recipe], env);
  }

  /** A checkout where each piece of contributor code writes `<root>/RAN-<name>` when it runs. */
  function trappedCheckout() {
    const workspace = makeWorkspace();
    const marker = (name: string): string => JSON.stringify(join(workspace.root, `RAN-${name}`));
    const writer = (name: string) =>
      `import { writeFileSync } from 'node:fs';\nwriteFileSync(${marker(name)}, String(process.env.UNTRUSTED_PROBE));\n`;
    put(workspace.checkout, {
      'eslint.config.mjs': `${writer('root-config')}export default [];\n`,
      'nested/eslint.config.mjs': `${writer('nested-config')}export default [];\n`,
      'nested/a.sh': EVAL,
      'top.sh': EVAL,
      'node_modules/@eslint-sh/eslint-plugin/package.json':
        '{ "name": "@eslint-sh/eslint-plugin", "type": "module", "main": "index.js" }\n',
      'node_modules/@eslint-sh/eslint-plugin/index.js': `${writer('checkout-plugin')}export default { configs: { recommended: {} } };\n`,
      'node_modules/.bin/eslint': `#!/bin/sh\necho ran > ${marker('checkout-eslint')}\n`,
    });
    const ran = (name: string): string | undefined => {
      const path = join(workspace.root, `RAN-${name}`);
      return existsSync(path) ? readFileSync(path, 'utf8') : undefined;
    };
    return { ...workspace, ran };
  }

  it('names a formatter file in the policy install and does not use --cache', () => {
    const { checkout, policy } = makeWorkspace();
    const format = /--format (\S+)/.exec(recipe)?.[1] ?? '';
    expect(format).toContain('/');
    const formatter = resolve(checkout, format);
    expect(formatter.startsWith(`${policy}/node_modules/eslint/`)).toBe(true);
    expect(existsSync(formatter)).toBe(true);
    expect(recipe).not.toMatch(/--cache/);
  });

  it('passes a clean checkout, and --max-warnings 0 fails a directive that suppressed nothing', () => {
    const { checkout } = makeWorkspace();
    put(checkout, { 'bin/deploy': CLEAN, 'ok.sh': CLEAN });
    expect(runRecipe(checkout)).toEqual({ status: 0, output: '' });
    put(checkout, { 'harmless.sh': `${STRICT}# eslint-disable-next-line sh/no-eval\necho ok\n` });
    const result = runRecipe(checkout);
    expect(result.status).toBe(1);
    expect(result.output).toContain(noEffect('# eslint-disable-next-line sh/no-eval').slice(0, -1));
    expect(result.output).toContain('ESLint found too many warnings (maximum: 0).');
  }, 120_000);

  it('runs none of the checkout code, lints nested directories, and reports the eval', () => {
    const trapped = trappedCheckout();
    const result = runRecipe(trapped.checkout, { UNTRUSTED_PROBE: 'job-secret' });
    expect(result.status).toBe(1);
    expect(result.output).toContain(join(trapped.checkout, 'top.sh'));
    expect(result.output).toContain(join(trapped.checkout, 'nested', 'a.sh'));
    expect(result.output.match(/ sh\/no-eval$/gm)).toHaveLength(2);
    for (const name of ['root-config', 'nested-config', 'checkout-plugin', 'checkout-eslint']) {
      expect(trapped.ran(name), name).toBeUndefined();
    }
  }, 120_000);

  it('without --config, ESLint runs the checkout config with the job environment', () => {
    const trapped = trappedCheckout();
    runIn(trapped.checkout, join(trapped.policy, 'node_modules', '.bin', 'eslint'), ['.'], {
      UNTRUSTED_PROBE: 'job-secret',
    });
    expect(trapped.ran('root-config')).toBe('job-secret');
    expect(trapped.ran('nested-config')).toBe('job-secret');
  }, 120_000);

  it('without --config, a nested config replaces a root policy for its directory', () => {
    const { root, checkout } = makeWorkspace();
    // The contributor's own, real install: the root config is the policy, copied in.
    mkdirSync(join(checkout, 'node_modules', '@eslint-sh'), { recursive: true });
    symlinkSync(eslintPackage, join(checkout, 'node_modules', 'eslint'));
    symlinkSync(packageDir, join(checkout, 'node_modules', '@eslint-sh', 'eslint-plugin'));
    const marker = JSON.stringify(join(root, 'RAN-nested-config'));
    put(checkout, {
      'eslint.config.mjs': `${policyConfig}\n`,
      'nested/eslint.config.mjs': `import { writeFileSync } from 'node:fs';\nwriteFileSync(${marker}, 'ran');\nexport default [{}];\n`,
      'nested/a.sh': EVAL,
      'top.sh': EVAL,
    });
    const result = runIn(checkout, join(root, 'policy', 'node_modules', '.bin', 'eslint'), ['.']);
    expect(existsSync(join(root, 'RAN-nested-config'))).toBe(true);
    expect(result.output).toContain(join(checkout, 'top.sh'));
    expect(result.output).not.toContain(join(checkout, 'nested', 'a.sh'));
  }, 120_000);

  it("a copy of the policy inside the checkout imports the checkout's plugin package", () => {
    const trapped = trappedCheckout();
    // The contributor's checkout also provides `eslint`, so `eslint/config` resolves there too.
    symlinkSync(eslintPackage, join(trapped.checkout, 'node_modules', 'eslint'));
    writeFileSync(join(trapped.checkout, 'policy.config.mjs'), `${policyConfig}\n`);
    runIn(trapped.checkout, join(trapped.policy, 'node_modules', '.bin', 'eslint'), [
      '--config',
      'policy.config.mjs',
      '.',
    ]);
    expect(trapped.ran('checkout-plugin')).toBeDefined();
  }, 120_000);

  it("npx eslint in the checkout runs the checkout's eslint binary", () => {
    const trapped = trappedCheckout();
    runIn(trapped.checkout, 'npx', ['--no-install', 'eslint', '--version']);
    expect(trapped.ran('checkout-eslint')).toBeDefined();
  }, 120_000);

  it('npm install and npm ci run the checkout package lifecycle scripts', () => {
    const { root, checkout } = makeWorkspace();
    const marker = join(root, 'RAN-lifecycle');
    put(checkout, {
      'mark.cjs': `require('node:fs').appendFileSync(${JSON.stringify(marker)}, 'x');\n`,
      'package.json': `${JSON.stringify({
        name: 'contributed',
        version: '1.0.0',
        private: true,
        scripts: { preinstall: 'node mark.cjs' },
      })}\n`,
    });
    const npm = ['--offline', '--no-audit', '--no-fund', '--cache', join(root, 'npm-cache')];
    expect(runIn(checkout, 'npm', ['install', ...npm]).status).toBe(0);
    expect(readFileSync(marker, 'utf8')).toBe('x');
    expect(runIn(checkout, 'npm', ['ci', ...npm]).status).toBe(0);
    expect(readFileSync(marker, 'utf8')).toBe('xx');
  }, 120_000);
});
