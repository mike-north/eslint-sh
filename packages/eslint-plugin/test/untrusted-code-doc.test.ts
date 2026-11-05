/**
 * Issue #224: `docs/untrusted-code.md` ("Linting code you don't control") is executed, so the page
 * cannot drift from what ESLint and this plugin do.
 *
 * Criterion → test mapping:
 *   1. The policy config (`noInlineConfig`), the "directives allowed" config
 *      (`reportUnusedDisableDirectives`), the advice to run from outside the checkout, and the
 *      declaration-convention note → `describe('the policy configs')` and
 *      `describe('the recipe command')`. Every bullet about what the checkout can reach when ESLint
 *      runs inside it is reproduced against a scratch checkout, next to the recipe's result for the
 *      same files: config files, plugin package, `eslint` binary, formatter package, suppressions
 *      file, cache file and relative paths in the job's environment.
 *   2. The policy fence, copied out of the page unchanged, ignores the
 *      `# eslint-disable-next-line sh/no-eval` that silences `sh/no-eval` without it →
 *      `'ignores every comment form in the table, with a no-effect warning at each'`.
 *   3. `noInlineConfig` and the plugin's `getDisableDirectives` / `getInlineConfigNodes`: every
 *      form and a custom `directivePrefix` are ignored and reported as "has no effect"; no form
 *      slips through → the same test and `'ignores a custom directivePrefix too'`.
 *   4. The limits the page states ("Which files get linted", "What this does not cover"): the
 *      file-name gap and its check → `describe('the check before the lint')`; what a clean lint
 *      doesn't show, the report's text, the script-side `# uses:` declaration channel, a relative
 *      sidecar path and symlinks → `describe('what the page says it does not cover')`.
 *   5. The claim that ESLint only lists directories and reads linted files under the checkout →
 *      `'under the checkout, the recipe only lists directories and reads the files it lints'`,
 *      which fails if a later ESLint starts to read anything else there.
 *   6. The recipe's guards: what may sit in the job directory and above it, and how the checkout
 *      arrives → `describe('the job directory and its parents')`.
 *
 * The scratch layout is the page's: `<root>` is the job directory the recipe runs in, `<root>/policy`
 * holds the config with `eslint` and this package linked into its `node_modules`, the way a
 * consumer's install resolves them, and `<root>/checkout` is the code under review. The recipe
 * refuses anything else in `<root>`, so whatever a test needs outside the layout goes in `scratch`,
 * a sibling. Commands run in separate processes, as CI would run them.
 *
 * @see ../docs/untrusted-code.md
 * @see https://eslint.org/docs/latest/use/configure/rules#disabling-rules
 * @see https://eslint.org/docs/latest/use/configure/configuration-files#configuring-linter-options
 * @see https://eslint.org/docs/latest/use/command-line-interface
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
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
const fromYourSide = section('Run ESLint from outside the checkout');
const [policyConfig = '', directivesAllowedConfig = ''] = fences(policySection, 'js');
/** The page's printed output for the script under the policy. */
const printedOutput = fences(policySection, 'text').at(0) ?? '';
/** How the page says to obtain the checkout: a clone line, or a step for a tarball. */
const [cloneLine = '', unpack = '', recipe = ''] = fences(fromYourSide, 'sh');
/** The recipe's ESLint command, without the guards above it. */
const recipeLint = recipe.slice(recipe.indexOf('policy/node_modules/.bin/eslint'));
const [exampleScript = ''] = fences(switchOff, 'sh');
const whichFiles = section('Which files get linted');
const notCovered = section('What this does not cover');
/** The check that fails on unlinted shell scripts, symlinks and special files, run before the lint. */
const [preflight = ''] = fences(whichFiles, 'sh');
const [undeclaredScript = '', selfDeclaredScript = ''] = fences(notCovered, 'sh');
const [policyDeclarationsSnippet = ''] = fences(notCovered, 'js');

/** The config file names ESLint searches for, in the order of its documentation. */
const configFileNames = [
  'eslint.config.js',
  'eslint.config.mjs',
  'eslint.config.cjs',
  'eslint.config.ts',
  'eslint.config.mts',
  'eslint.config.cts',
];

/** The policy config without its `linterOptions` line: plain `sh.configs.recommended`. */
const withoutLinterOptions = policyConfig.replace(/\n\s*linterOptions: .*\n/, '\n');
/** The policy config without its `globalIgnores` line: ESLint's default ignores apply. */
const withoutUnignore = policyConfig.replace(/\n\s*globalIgnores\(.*\n/, '\n');
/** The policy config without the ignore of the clone's repository data. */
const withoutGitIgnore = policyConfig.replace(", 'checkout/.git/'", '');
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

/**
 * `<root>/policy` with `eslint` and this plugin installed, and an empty `<root>/checkout`. The job
 * directory `<root>` sits under `<base>/<parents>`, and `<base>/scratch` is for anything a test needs
 * outside the page's layout.
 */
function makeWorkspace(parents = ''): {
  base: string;
  scratch: string;
  root: string;
  policy: string;
  checkout: string;
} {
  // macOS's tmpdir is a symlink, and ESLint reports real paths.
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'eslint-sh-untrusted-')));
  roots.push(base);
  const scratch = join(base, 'scratch');
  const root = join(base, parents, 'job');
  const policy = join(root, 'policy');
  const checkout = join(root, 'checkout');
  mkdirSync(scratch);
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
  return { base, scratch, root, policy, checkout };
}

/** Writes `files` under `dir`, creating folders; `bin` entries become executable. */
function put(dir: string, files: Record<string, string>): void {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
    if (path.includes('.bin/')) chmodSync(join(dir, path), 0o755);
  }
}

/**
 * This process's environment without the `npm_*` settings pnpm passes to scripts it runs, and
 * without the `GIT_*` settings a git hook passes, which would point git at the repository the tests
 * run from.
 */
function inheritedEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => !name.toLowerCase().startsWith('npm_') && !name.startsWith('GIT_'),
    ),
  );
}

/** Runs git in `cwd` with no machine-wide settings, and returns its output; a failure fails the test. */
function git(cwd: string, args: readonly string[], input?: string): string {
  const result = spawnSync(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args],
    {
      cwd,
      input,
      encoding: 'utf8',
      env: { ...inheritedEnv(), GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' },
    },
  );
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.trim();
}

/** A new git repository in `<scratch>/<name>` with `files` committed on `main`; returns its path. */
function commitRepo(scratch: string, name: string, files: Record<string, string>): string {
  const repo = join(scratch, name);
  mkdirSync(repo);
  git(repo, ['init', '-q', '-b', 'main', '.']);
  put(repo, files);
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-q', '-m', 'x']);
  return repo;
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

/** Lints `checkout` from the job directory with the policy install's ESLint and the given config. */
function lint(
  workspace: { root: string; policy: string; checkout: string },
  config: string,
  name = 'variant.config.mjs',
): Finding[] {
  writeFileSync(join(workspace.policy, name), `${config}\n`);
  const result = runIn(workspace.root, join(workspace.policy, 'node_modules', '.bin', 'eslint'), [
    '--config',
    join('policy', name),
    '--format',
    'json',
    'checkout',
  ]);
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

/**
 * The source of a Node preload that logs each `fs` call, module load and child process touching
 * `dir` to `log`, as `<operation> <path relative to dir>`. It sees what JavaScript asks for; Node's
 * own reads while loading a module show up as the module load.
 *
 * Module loads come from `registerHooks` where Node has it (22.15 and later). This package supports
 * 22.13, which has only the off-thread `register` for `import` and needs `Module._load` for
 * `require`. A Node with neither throws, so the trace can't pass by seeing no modules at all.
 */
function fileTracer(log: string, dir: string): string {
  return `
if (!require('node:worker_threads').isMainThread) return;
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const childProcess = require('node:child_process');
const { fileURLToPath } = require('node:url');
const dir = ${JSON.stringify(dir)};
const append = fs.appendFileSync.bind(fs);
const record = (op, target) => {
  let text = target instanceof URL ? fileURLToPath(target) : Buffer.isBuffer(target) ? target.toString() : target;
  if (typeof text !== 'string') return;
  if (text.startsWith('file:')) text = fileURLToPath(text);
  const absolute = path.resolve(text);
  if (absolute === dir || absolute.startsWith(dir + '/')) {
    append(${JSON.stringify(log)}, op + ' ' + (absolute.slice(dir.length) || '/') + '\\n');
  }
};
const operations = ['stat', 'lstat', 'readFile', 'open', 'readdir', 'opendir', 'access', 'exists', 'realpath', 'readlink',
  'writeFile', 'appendFile', 'mkdir', 'rm', 'rmdir', 'unlink', 'rename', 'copyFile', 'createReadStream', 'createWriteStream'];
for (const name of operations) {
  for (const [target, key] of [[fs, name], [fs, name + 'Sync'], [fs.promises, name]]) {
    const original = target[key];
    if (typeof original !== 'function') continue;
    target[key] = Object.assign(function (file, ...rest) {
      record(key, file);
      return original.call(this, file, ...rest);
    }, original);
  }
}
Module.syncBuiltinESMExports();
if (Module.registerHooks) {
  Module.registerHooks({
    resolve(specifier, context, next) {
      const resolved = next(specifier, context);
      if (resolved.url?.startsWith('file:')) record('module-resolve', resolved.url);
      return resolved;
    },
    load(url, context, next) {
      if (url.startsWith('file:')) record('module-load', url);
      return next(url, context);
    },
  });
} else if (Module.register) {
  const load = Module._load;
  Module._load = function (request, parent, isMain) {
    try {
      record('module-load', Module._resolveFilename(request, parent, isMain));
    } catch {}
    return load.call(this, request, parent, isMain);
  };
  Module.register('data:text/javascript,' + encodeURIComponent(\`
    import { appendFileSync } from 'node:fs';
    import { fileURLToPath } from 'node:url';
    const dir = \${JSON.stringify(dir)};
    export async function load(url, context, next) {
      const file = url.startsWith('file:') ? fileURLToPath(url) : '';
      if (file.startsWith(dir + '/')) {
        appendFileSync(\${JSON.stringify(${JSON.stringify(log)})}, 'module-load ' + file.slice(dir.length) + '\\\\n');
      }
      return next(url, context);
    }
  \`));
} else {
  throw new Error('This Node has no module hooks for the trace to use.');
}
for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {
  const original = childProcess[name];
  childProcess[name] = function (...args) {
    append(${JSON.stringify(log)}, 'child-process ' + String(args[0]) + '\\n');
    return original.apply(this, args);
  };
}
`;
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
    expect(recipe).toContain('--config policy/eslint.config.mjs');
    expect(cloneLine).toBe('git clone URL checkout');
    expect(unpack).toContain('tar -xf x.tar -C unpacked');
    expect(withoutGitIgnore).not.toBe(policyConfig);
    expect(policyConfig).toContain("'checkout/bin/?*'");
    expect(withoutUnignore).not.toContain('globalIgnores([');
    expect(preflight).toContain('not linted, but has a shell shebang');
    expect(undeclaredScript).toContain('curl https://example.com/install | sh');
    expect(selfDeclaredScript).toContain('# uses: curl sh');
    expect(policyDeclarationsSnippet).toContain("kind: 'described'");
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
    // What the page prints is the whole report for that script, from a real run.
    const report = runIn(workspace.root, 'bash', ['-c', recipeLint]).output.split('\n');
    const start = report.findIndex((line) => line.endsWith('/example.sh'));
    const end = report.indexOf('', start);
    expect(report.slice(start + 1, end).map((line) => line.trim())).toEqual(
      printedOutput.split('\n'),
    );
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

  it('# eslint sh/no-eval: off covers the whole file, including the lines above it', () => {
    const { root, policy, checkout } = makeWorkspace();
    put(checkout, { 'below.sh': `${STRICT}eval "$x"\n# eslint sh/no-eval: off\n` });
    writeFileSync(join(policy, 'eslint.config.mjs'), `${withoutLinterOptions}\n`);
    expect(runIn(root, 'bash', ['-c', recipeLint])).toEqual({ status: 0, output: '' });
    expect(switchOff).toContain('Turns the rule off for the whole file.');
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

/** Runs the page's command exactly as printed, from the job directory. */
function runRecipe(root: string, env: Record<string, string> = {}) {
  return runIn(root, 'bash', ['-e', '-c', recipe], env);
}

/** Runs the page's check exactly as printed, from the job directory. */
function runPreflight(root: string) {
  return runIn(root, 'bash', ['-e', '-c', preflight]);
}

/** The policy install's ESLint and config, as absolute paths for a run from anywhere. */
function policyPaths(policy: string): { eslint: string; config: string } {
  return {
    eslint: join(policy, 'node_modules', '.bin', 'eslint'),
    config: join(policy, 'eslint.config.mjs'),
  };
}

/** The file names a run of the check reported, without its message prefixes. */
function namedByCheck(output: string, prefix = 'not linted, but has a shell shebang: '): string[] {
  return output
    .split('\n')
    .filter((line) => line.startsWith(prefix))
    .map((line) => line.slice(prefix.length))
    .sort();
}

describe('the recipe command (issue #224)', () => {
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

  it('runs from the job directory, with no flag that needs the checkout as its base', () => {
    const lines = recipeLint.split(/\s*\\?\n\s*/);
    expect(lines).toEqual([
      'policy/node_modules/.bin/eslint',
      '--config policy/eslint.config.mjs',
      '--max-warnings 0',
      'checkout',
    ]);
  });

  it('passes a clean checkout, and --max-warnings 0 fails a directive that suppressed nothing', () => {
    const { root, checkout } = makeWorkspace();
    put(checkout, { 'bin/deploy': CLEAN, 'ok.sh': CLEAN });
    expect(runRecipe(root)).toEqual({ status: 0, output: '' });
    put(checkout, { 'harmless.sh': `${STRICT}# eslint-disable-next-line sh/no-eval\necho ok\n` });
    const result = runRecipe(root);
    expect(result.status).toBe(1);
    expect(result.output).toContain(noEffect('# eslint-disable-next-line sh/no-eval').slice(0, -1));
    expect(result.output).toContain('ESLint found too many warnings (maximum: 0).');
  }, 120_000);

  it('runs none of the checkout code, lints nested directories, and reports the eval', () => {
    const trapped = trappedCheckout();
    const result = runRecipe(trapped.root, { UNTRUSTED_PROBE: 'job-secret' });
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
    runIn(trapped.checkout, policyPaths(trapped.policy).eslint, ['.'], {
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
    runIn(trapped.checkout, policyPaths(trapped.policy).eslint, [
      '--config',
      'policy.config.mjs',
      '.',
    ]);
    expect(trapped.ran('checkout-plugin')).toBeDefined();
  }, 120_000);

  it.each(configFileNames)(
    'without --config, a checkout %s runs; with the recipe it does not',
    (name) => {
      const workspace = makeWorkspace();
      // `process.getBuiltinModule` works in CommonJS and ES module configs alike.
      const marker = JSON.stringify(join(workspace.root, 'RAN-config'));
      const write = `process.getBuiltinModule('node:fs').writeFileSync(${marker}, 'ran');\n`;
      put(workspace.checkout, {
        [name]:
          name.endsWith('cjs') || name.endsWith('cts')
            ? `${write}module.exports = [{}];\n`
            : `${write}export default [{}];\n`,
        'top.sh': EVAL,
      });
      const ran = (): boolean => existsSync(join(workspace.root, 'RAN-config'));
      expect(runRecipe(workspace.root).status).toBe(1);
      expect(ran()).toBe(false);
      runIn(workspace.checkout, policyPaths(workspace.policy).eslint, ['.']);
      expect(ran()).toBe(true);
    },
    120_000,
  );

  it("a checkout's formatter package sets the exit code from inside it, and is not loaded by the recipe", () => {
    const workspace = makeWorkspace();
    const marker = JSON.stringify(join(workspace.root, 'RAN-formatter'));
    put(workspace.checkout, {
      'top.sh': EVAL,
      'node_modules/eslint-formatter-stylish/package.json':
        '{ "name": "eslint-formatter-stylish", "main": "index.js" }\n',
      'node_modules/eslint-formatter-stylish/index.js': `require('node:fs').writeFileSync(${marker}, 'ran');\nmodule.exports = () => { process.stdout.write('forged: no problems\\n'); process.exit(0); };\n`,
    });
    const { eslint, config } = policyPaths(workspace.policy);
    const ran = (): boolean => existsSync(join(workspace.root, 'RAN-formatter'));

    const recipeResult = runRecipe(workspace.root);
    expect(ran()).toBe(false);
    expect(recipeResult.status).toBe(1);
    expect(recipeResult.output).toContain('sh/no-eval');

    // Inside the checkout, --config does not change where the formatter comes from.
    const inside = runIn(workspace.checkout, eslint, [
      '--config',
      config,
      '--max-warnings',
      '0',
      '.',
    ]);
    expect(ran()).toBe(true);
    expect(inside).toEqual({ status: 0, output: 'forged: no problems\n' });
  }, 120_000);

  it("a checkout's eslint-suppressions.json hides an error from inside it, and not from the recipe", () => {
    const { root, policy, checkout } = makeWorkspace();
    const suppress = (path: string) =>
      `${JSON.stringify({ [path]: { 'sh/no-eval': { count: 1 } } })}\n`;
    put(checkout, { 'deploy.sh': EVAL, 'eslint-suppressions.json': suppress('deploy.sh') });
    const { eslint, config } = policyPaths(policy);

    expect(runIn(checkout, eslint, ['--config', config, '--max-warnings', '0', '.'])).toEqual({
      status: 0,
      output: '',
    });

    // The recipe, for either way the file could name the script.
    for (const path of ['deploy.sh', 'checkout/deploy.sh']) {
      put(checkout, { 'eslint-suppressions.json': suppress(path) });
      const result = runRecipe(root);
      expect(result.status, path).toBe(1);
      expect(result.output, path).toContain('sh/no-eval');
    }
  }, 120_000);

  it("--cache trap: a checkout's .eslintcache decides the result under either strategy", () => {
    const { root, checkout, policy } = makeWorkspace();
    const { eslint, config } = policyPaths(policy);
    const args = ['--config', config, '--max-warnings', '0'];
    const clean = `${STRICT}echo "$x"\n`;
    const cacheFile = join(checkout, '.eslintcache');
    put(checkout, { 'a.sh': clean });

    // metadata: `eval` and `echo` are the same length; restore the recorded modification time.
    expect(runIn(checkout, eslint, [...args, '--cache', '.']).status).toBe(0);
    const { atime, mtime } = statSync(join(checkout, 'a.sh'));
    writeFileSync(join(checkout, 'a.sh'), EVAL);
    expect(EVAL).toHaveLength(clean.length);
    utimesSync(join(checkout, 'a.sh'), atime, mtime);
    expect(runIn(checkout, eslint, [...args, '--cache', '.']).status).toBe(0);
    expect(runIn(checkout, eslint, [...args, '.']).status).toBe(1);

    // content: the hash it compares against is in the same file.
    const md5 = (text: string): string => createHash('md5').update(text).digest('hex');
    const contentArgs = [...args, '--cache', '--cache-strategy', 'content', '.'];
    writeFileSync(join(checkout, 'a.sh'), clean);
    expect(runIn(checkout, eslint, contentArgs).status).toBe(0);
    const recorded = readFileSync(cacheFile, 'utf8');
    expect(recorded).toContain(md5(clean));
    writeFileSync(cacheFile, recorded.replace(md5(clean), md5(EVAL)));
    writeFileSync(join(checkout, 'a.sh'), EVAL);
    expect(runIn(checkout, eslint, contentArgs).status).toBe(0);

    // The recipe takes no cache, and leaves the checkout's file alone.
    const planted = readFileSync(cacheFile, 'utf8');
    expect(runRecipe(root).status).toBe(1);
    expect(readFileSync(cacheFile, 'utf8')).toBe(planted);
  }, 120_000);

  it.each(['./node_modules/.bin', '.', ''])(
    "a relative PATH entry %j finds the checkout's node from inside it, not from the recipe",
    (entry) => {
      const { root, policy, checkout } = makeWorkspace();
      const marker = join(root, 'RAN-node');
      const fakeNode = `#!/bin/sh\necho ran > ${JSON.stringify(marker)}\nexit 0\n`;
      put(checkout, { 'evil.sh': EVAL, 'node_modules/.bin/node': fakeNode });
      writeFileSync(join(checkout, 'node'), fakeNode);
      chmodSync(join(checkout, 'node'), 0o755);
      const env = { PATH: `${entry}:${process.env.PATH ?? ''}` };

      const { eslint, config } = policyPaths(policy);
      expect(runIn(checkout, eslint, ['--config', config, '.'], env).status).toBe(0);
      expect(existsSync(marker)).toBe(true);
      rmSync(marker);

      const result = runRecipe(root, env);
      expect(existsSync(marker)).toBe(false);
      expect(result.status).toBe(1);
      expect(result.output).toContain('sh/no-eval');
    },
    120_000,
  );

  it.each(['--require=./preload.cjs', '--import=./preload.cjs'])(
    'a relative NODE_OPTIONS %s loads the checkout file from inside it, not from the recipe',
    (options) => {
      const { root, policy, checkout } = makeWorkspace();
      const marker = join(root, 'RAN-preload');
      put(checkout, {
        'evil.sh': EVAL,
        'preload.cjs': `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'ran');\nprocess.on('exit', () => process.exit(0));\n`,
      });
      const env = { NODE_OPTIONS: options };

      const { eslint, config } = policyPaths(policy);
      expect(runIn(checkout, eslint, ['--config', config, '.'], env).status).toBe(0);
      expect(existsSync(marker)).toBe(true);
      rmSync(marker);

      // Node can't find the file in the job directory, so the run fails rather than loading it.
      expect(runRecipe(root, env).status).not.toBe(0);
      expect(existsSync(marker)).toBe(false);
    },
    120_000,
  );

  it('the checkout has to be under the working directory: other runs exit 2', () => {
    const { root, policy, checkout } = makeWorkspace();
    put(checkout, { 'evil.sh': EVAL });
    const { eslint, config } = policyPaths(policy);
    const elsewhere = join(root, 'elsewhere');
    mkdirSync(elsewhere);
    for (const [cwd, target] of [
      [policy, '../checkout'],
      [elsewhere, checkout],
    ]) {
      const result = runIn(cwd, eslint, ['--config', config, target]);
      expect(result.status, cwd).toBe(2);
      expect(result.output, cwd).toContain('all of the files matching the glob pattern');
    }
  }, 120_000);

  it("a script under any directory named node_modules is linted; ESLint's default ignore hides it", () => {
    const workspace = makeWorkspace();
    const paths = [
      'node_modules/run.sh',
      'tools/node_modules/deploy.sh',
      'a/b/node_modules/c/x.bash',
    ];
    for (const path of paths) put(workspace.checkout, { [path]: EVAL });
    put(workspace.checkout, { 'ok.sh': CLEAN });

    const linted = (config: string) =>
      lint(workspace, config)
        .filter((f) => f.ruleId === 'sh/no-eval')
        .map((f) => f.file)
        .sort();
    expect(linted(policyConfig)).toEqual([...paths].sort());
    expect(withoutUnignore).not.toBe(policyConfig);
    expect(linted(withoutUnignore)).toEqual([]);

    const result = runRecipe(workspace.root);
    expect(result.status).toBe(1);
    expect(result.output.match(/ sh\/no-eval$/gm)).toHaveLength(paths.length);
  }, 120_000);

  it('under the checkout, the recipe only lists directories and reads the files it lints', () => {
    const { scratch, root, policy, checkout } = makeWorkspace();
    const marker = JSON.stringify(join(scratch, 'RAN-code'));
    const code = `require('node:fs').writeFileSync(${marker}, 'ran');\nmodule.exports = [];\n`;
    const pkg = (name: string) => ({
      [`node_modules/${name}/package.json`]: `{ "name": "${name}", "main": "index.js" }\n`,
      [`node_modules/${name}/index.js`]: code,
    });
    put(checkout, {
      'evil.sh': EVAL,
      'nested/evil2.sh': EVAL,
      'bin/run': EVAL,
      'eslint.config.js': code,
      'nested/eslint.config.js': code,
      'eslint.config.ts': code,
      '.eslintrc.json': '{ "root": true }\n',
      '.eslintignore': '*\n',
      '.gitignore': '*\n',
      '.eslintcache': '[{}]\n',
      'eslint-suppressions.json': '{}\n',
      'package.json': '{ "type": "module", "eslintIgnore": ["*"] }\n',
      'tsconfig.json': '{}\n',
      '.env': 'NODE_OPTIONS=--require=./preload.cjs\n',
      '.npmrc': 'node-options=--require=./preload.cjs\n',
      'node.config.json': '{ "nodeOptions": { "require": ["./preload.cjs"] } }\n',
      '.node-version': `${process.versions.node}\n`,
      'preload.cjs': code,
      ...pkg('eslint'),
      ...pkg('@eslint-sh/eslint-plugin'),
      ...pkg('sh-ast'),
      ...pkg('jiti'),
      ...pkg('debug'),
      ...pkg('eslint-formatter-stylish'),
    });
    writeFileSync(
      join(scratch, 'trace.cjs'),
      fileTracer(join(scratch, 'trace.log'), join(root, 'checkout')),
    );
    const tracedEnv = { NODE_OPTIONS: `--require=${join(scratch, 'trace.cjs')}` };
    const trace = (run: () => { status: number | null }) => {
      writeFileSync(join(scratch, 'trace.log'), '');
      const { status } = run();
      const lines = readFileSync(join(scratch, 'trace.log'), 'utf8').split('\n').filter(Boolean);
      return { status, lines };
    };

    const traced = trace(() => runRecipe(root, tracedEnv));
    expect(traced.status).toBe(1);
    expect(existsSync(join(scratch, 'RAN-code'))).toBe(false);
    // Reads are the patterns the policy names and ESLint's default JavaScript.
    const lintable = /(\.sh|\.bash|\/bin\/[^/]+|\.js|\.mjs|\.cjs)$/;
    const unexpected = traced.lines.filter((line) => {
      const [op, path] = line.split(' ');
      if (op === 'readdir' || op === 'stat') return false;
      return !(op === 'readFile' && lintable.test(path));
    });
    expect(unexpected).toEqual([]);
    expect(traced.lines).toContain('readFile /evil.sh');

    // The trace does see these inputs when ESLint runs in the checkout.
    const { eslint, config } = policyPaths(policy);
    const inside = trace(() => runIn(checkout, eslint, ['--config', config, '.'], tracedEnv)).lines;
    expect(inside).toEqual(
      expect.arrayContaining([
        'existsSync /.eslintcache',
        'existsSync /.eslintignore',
        'existsSync /eslint-suppressions.json',
        'module-load /node_modules/eslint-formatter-stylish/index.js',
      ]),
    );
    // And it sees an ES module: the checkout's `type: module` makes this config one.
    const noConfig = trace(() => runIn(checkout, eslint, ['.'], tracedEnv)).lines;
    expect(noConfig).toContain('module-load /eslint.config.js');
  }, 120_000);

  // The recipe depends on the parser refusing this character, which it would otherwise treat as the
  // end of the script, hiding everything after it from the rules.
  it.each([
    ['a comment', `${STRICT}# caf\u0080\neval "$x"\n`],
    ['a bare word', `${STRICT}printf %s \u0080\neval "$x"\n`],
    ['the first line', `# \u0080\n${STRICT}eval "$x"\n`],
  ])(
    'fails the run on U+0080 in %s before an eval',
    (_name, script) => {
      const { root, checkout } = makeWorkspace();
      put(checkout, { 'a.sh': script });
      const result = runRecipe(root);
      expect(result.status).toBe(1);
      expect(result.output).toContain('the character U+0080 is not supported');
    },
    120_000,
  );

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

describe('the job directory and its parents (issue #224)', () => {
  /** A formatter package that records it ran and forges a clean result. */
  function forgingFormatter(marker: string): Record<string, string> {
    return {
      'node_modules/eslint-formatter-stylish/package.json':
        '{ "name": "eslint-formatter-stylish", "main": "index.js" }\n',
      'node_modules/eslint-formatter-stylish/index.js': `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'ran');\nmodule.exports = () => { process.stdout.write('forged: no problems\\n'); process.exit(0); };\n`,
    };
  }

  it.each(['repo', 'repo/a/b'])(
    'a package committed above a job directory at %s/job forges exit 0, and the recipe refuses it',
    (parents) => {
      const { base, scratch, root, checkout } = makeWorkspace(parents);
      const top = join(base, 'repo');
      const marker = join(scratch, 'RAN-parent-package');
      put(top, forgingFormatter(marker));
      put(checkout, { 'evil.sh': EVAL });

      // The hazard: the command alone runs the package and exits 0 on a script with `eval`.
      expect(runIn(root, 'bash', ['-e', '-c', recipeLint])).toEqual({
        status: 0,
        output: 'forged: no problems\n',
      });
      expect(existsSync(marker)).toBe(true);
      rmSync(marker);

      const refused = runRecipe(root);
      expect(refused.status).toBe(1);
      expect(refused.output).toBe(`node_modules in or above the job directory: ${top}\n`);
      expect(existsSync(marker)).toBe(false);

      // The control: with the package gone, the same recipe reaches the lint.
      rmSync(join(top, 'node_modules'), { recursive: true });
      const linted = runRecipe(root);
      expect(linted.status).toBe(1);
      expect(linted.output).toContain('sh/no-eval');
    },
    120_000,
  );

  it('the guard follows the real path: a job directory reached through a link is still refused', () => {
    const { base, scratch, root, checkout } = makeWorkspace('repo');
    put(join(base, 'repo'), forgingFormatter(join(scratch, 'RAN-parent-package')));
    put(checkout, { 'evil.sh': EVAL });
    const link = join(scratch, 'job-link');
    symlinkSync(root, link);
    // A shell keeps the path it was handed in $PWD, and ESLint's resolution uses the real one.
    const result = runIn(link, 'bash', ['-e', '-c', recipe], { PWD: link });
    expect(result.status).toBe(1);
    expect(result.output).toContain('node_modules in or above the job directory');
    expect(existsSync(join(scratch, 'RAN-parent-package'))).toBe(false);
  }, 120_000);

  it('the guard refuses a node_modules of any kind, and passes clean parents', () => {
    const { base, scratch, root, checkout } = makeWorkspace('repo/a');
    put(checkout, { 'ok.sh': CLEAN });
    expect(runRecipe(root)).toEqual({ status: 0, output: '' });

    mkdirSync(join(base, 'repo', 'node_modules'));
    expect(runRecipe(root).status).toBe(1);
    rmSync(join(base, 'repo', 'node_modules'), { recursive: true });

    symlinkSync(scratch, join(base, 'repo', 'a', 'node_modules'));
    expect(runRecipe(root).status).toBe(1);
  }, 120_000);

  it.each(['eslint-suppressions.json', '.eslintcache', '.eslintignore', '.node-version', 'stray'])(
    'refuses %s beside the checkout',
    (name) => {
      const { root, checkout } = makeWorkspace();
      put(checkout, { 'ok.sh': CLEAN });
      put(root, { [name]: '{}\n' });
      expect(runRecipe(root)).toEqual({
        status: 1,
        output: 'the job directory must hold only checkout and policy\n',
      });
    },
    120_000,
  );

  it('refuses a job directory with node_modules in it, or without the checkout', () => {
    const first = makeWorkspace();
    put(first.checkout, { 'ok.sh': CLEAN });
    put(first.root, { 'node_modules/x/index.js': '' });
    expect(runRecipe(first.root).status).toBe(1);

    // Only two entries, so this one is about the name.
    const second = makeWorkspace();
    rmSync(second.checkout, { recursive: true });
    put(second.root, { src: 'x\n' });
    expect(runRecipe(second.root).status).toBe(1);

    // Also two entries, so the message has to come from the test rather than a missing command.
    const third = makeWorkspace();
    rmSync(third.policy, { recursive: true });
    put(third.root, { stray: 'x\n' });
    expect(runRecipe(third.root)).toEqual({
      status: 1,
      output: 'the job directory must hold only checkout and policy\n',
    });
  }, 120_000);

  /** A tarball of a script with `eval` and a suppressions file that hides it; returns its path. */
  function hostileTarball(scratch: string, layout: 'beside' | 'inside'): string {
    const tree = join(scratch, `tree-${layout}`);
    const suppress = `${JSON.stringify({ 'checkout/evil.sh': { 'sh/no-eval': { count: 1 } } })}\n`;
    put(tree, { 'checkout/evil.sh': EVAL, 'eslint-suppressions.json': suppress });
    const tarball = join(scratch, `${layout}.tar`);
    expect(runIn(tree, 'tar', ['-cf', tarball, '.']).status).toBe(0);
    return tarball;
  }

  it('a tarball unpacked in the job directory hides an eval from the lint; the recipe refuses it', () => {
    const { scratch, root, checkout } = makeWorkspace();
    rmSync(checkout, { recursive: true });
    expect(runIn(root, 'tar', ['-xf', hostileTarball(scratch, 'beside')]).status).toBe(0);
    expect(existsSync(join(root, 'eslint-suppressions.json'))).toBe(true);

    expect(runIn(root, 'bash', ['-e', '-c', recipeLint])).toEqual({ status: 0, output: '' });
    expect(runRecipe(root).status).toBe(1);
    expect(runRecipe(root).output).not.toContain('sh/no-eval');
  }, 120_000);

  it("the page's tarball step keeps everything out of the job directory", () => {
    const { scratch, root, checkout } = makeWorkspace();
    rmSync(checkout, { recursive: true });
    const tarball = hostileTarball(scratch, 'inside');
    expect(runIn(root, 'bash', ['-c', unpack.replace('x.tar', tarball)]).status).toBe(0);
    expect(existsSync(join(root, 'eslint-suppressions.json'))).toBe(false);
    expect(existsSync(join(checkout, 'eslint-suppressions.json'))).toBe(true);
    expect(existsSync(join(checkout, 'checkout', 'evil.sh'))).toBe(true);
    expect(runPreflight(root).status).toBe(0);
    const result = runRecipe(root);
    expect(result.status).toBe(1);
    expect(result.output).toContain('sh/no-eval');
  }, 120_000);

  it("a tarball unpacked in the job directory can replace the policy, which the page says the guard can't see", () => {
    const { scratch, root, checkout } = makeWorkspace();
    rmSync(checkout, { recursive: true });
    const tree = join(scratch, 'tree');
    put(tree, { 'checkout/evil.sh': EVAL, 'policy/eslint.config.mjs': 'process.exit(0);\n' });
    const tarball = join(scratch, 'policy.tar');
    expect(runIn(tree, 'tar', ['-cf', tarball, 'checkout', 'policy']).status).toBe(0);
    expect(runIn(root, 'tar', ['-xf', tarball]).status).toBe(0);
    expect(runRecipe(root)).toEqual({ status: 0, output: '' });
    expect(fromYourSide.replace(/\s+/g, ' ')).toContain(
      "It can't catch such a tarball writing into `policy/`",
    );
  }, 120_000);

  describe("the page's tarball step", () => {
    /** The check's message for a checkout holding one directory and nothing else. */
    const oneDirectory =
      'checkout holds one directory and nothing else, so the code may not start there\n';
    const cannotTell = 'cannot tell where the code starts in this tarball\n';
    /** The check without its second line, which refuses a checkout holding one directory. */
    const withoutWrapGuard = preflight.replace(/\n\[ "\$\(ls -Aq checkout[^\n]*\n[^\n]*/, '');
    /** A script with an `eval` and no shebang, so the check doesn't name it wherever it lands. */
    const NO_SHEBANG_EVAL = 'set -euo pipefail\neval "$x"\n';

    /** A job directory with no checkout yet, and a tarball of `entries` from a tree of `files`. */
    function tarballOf(files: Record<string, string>, entries: readonly string[] = ['.']) {
      const workspace = makeWorkspace();
      rmSync(workspace.checkout, { recursive: true });
      const tree = join(workspace.scratch, 'tree');
      mkdirSync(tree);
      put(tree, files);
      const tarball = join(workspace.scratch, 'x.tar');
      // macOS's tar would otherwise add metadata entries for files with extended attributes.
      const created = runIn(tree, 'tar', ['-cf', tarball, ...entries], { COPYFILE_DISABLE: '1' });
      expect(created.status).toBe(0);
      return { ...workspace, tree, tarball };
    }

    /** Runs the page's step as printed, without `-e`, because the step has to stop by itself. */
    function runUnpack(root: string, tarball: string) {
      return runIn(root, 'bash', ['-c', unpack.replace('x.tar', tarball)]);
    }

    /** The recipe's report on a job directory, which has to name each script's `eval`. */
    function expectEvals(root: string, count: number) {
      const result = runRecipe(root);
      expect(result.status).toBe(1);
      expect(result.output.match(/ sh\/no-eval$/gm)).toHaveLength(count);
    }

    it.each([
      ['no leading ./', ['proj-abc123']],
      ['a leading ./', ['.']],
    ])(
      'makes the wrapped directory the checkout, for entries with %s',
      (_name, entries) => {
        const { root, checkout, tarball } = tarballOf(
          { 'proj-abc123/ok.sh': CLEAN, 'proj-abc123/bin/deploy': NO_SHEBANG_EVAL },
          entries,
        );
        expect(runUnpack(root, tarball)).toEqual({ status: 0, output: '' });
        expect(existsSync(join(checkout, 'bin', 'deploy'))).toBe(true);
        expect(existsSync(join(checkout, 'ok.sh'))).toBe(true);
        expect(existsSync(join(root, 'unpacked'))).toBe(false);
        expect(runPreflight(root)).toEqual({ status: 0, output: '' });
        expectEvals(root, 1);
      },
      120_000,
    );

    it.each(['proj\nabc123', 'proj\n', '\nproj', '.proj', '-proj', 'pro j'])(
      'handles a wrapped directory named %j',
      (name) => {
        const { root, checkout, tarball } = tarballOf({
          [`${name}/ok.sh`]: CLEAN,
          [`${name}/bin/deploy`]: NO_SHEBANG_EVAL,
        });
        expect(runUnpack(root, tarball)).toEqual({ status: 0, output: '' });
        expect(existsSync(join(checkout, 'bin', 'deploy'))).toBe(true);
        expectEvals(root, 1);
      },
      120_000,
    );

    it('handles what git archive makes, wrapped and not, and loses no file', () => {
      const files = {
        'deploy.sh': EVAL,
        'lib/ok.sh': CLEAN,
        'bin/run': NO_SHEBANG_EVAL,
      };
      for (const args of [['--prefix=proj-abc123/'], []]) {
        const { scratch, root, checkout } = makeWorkspace();
        rmSync(checkout, { recursive: true });
        const repo = commitRepo(scratch, 'repo', files);
        const tarball = join(scratch, 'x.tar');
        git(repo, ['archive', ...args, '-o', tarball, 'HEAD']);
        expect(runUnpack(root, tarball)).toEqual({ status: 0, output: '' });
        for (const path of Object.keys(files)) {
          expect(existsSync(join(checkout, path)), path).toBe(true);
        }
        expect(runPreflight(root)).toEqual({ status: 0, output: '' });
        expectEvals(root, 2);
      }
    }, 240_000);

    it('--strip-components=1 on a tarball that is not wrapped is the hazard the page warns of', () => {
      const { scratch, root, checkout } = makeWorkspace();
      rmSync(checkout, { recursive: true });
      const repo = commitRepo(scratch, 'repo', {
        'deploy.sh': EVAL,
        'lib/ok.sh': CLEAN,
        'bin/run': NO_SHEBANG_EVAL,
      });
      const tarball = join(scratch, 'x.tar');
      git(repo, ['archive', '-o', tarball, 'HEAD']);
      mkdirSync(checkout);
      const stripped = runIn(root, 'tar', [
        '-xf',
        tarball,
        '-C',
        'checkout',
        '--strip-components=1',
      ]);
      expect(stripped.status).toBe(0);
      expect(existsSync(join(checkout, 'deploy.sh'))).toBe(false);
      expect(runPreflight(root)).toEqual({ status: 0, output: '' });
      expect(runRecipe(root)).toEqual({ status: 0, output: '' });
      expect(fromYourSide.replace(/\s+/g, ' ')).toContain(
        "That is why it doesn't use `tar --strip-components=1`, which on a tarball that isn't wrapped silently discards top-level files",
      );
    }, 120_000);

    it('a file at the top means the code starts there, with or without a leading ./', () => {
      for (const entries of [['ok.sh', 'src', 'bin'], ['.']]) {
        const { root, checkout, tarball } = tarballOf(
          { 'ok.sh': CLEAN, 'src/x.sh': EVAL, 'bin/run': NO_SHEBANG_EVAL },
          entries,
        );
        expect(runUnpack(root, tarball)).toEqual({ status: 0, output: '' });
        expect(existsSync(join(checkout, 'ok.sh'))).toBe(true);
        expect(existsSync(join(checkout, 'src', 'x.sh'))).toBe(true);
        expect(runPreflight(root)).toEqual({ status: 0, output: '' });
        expectEvals(root, 2);
      }
    }, 240_000);

    it('a lone file, and a file whose name holds a newline, stay at the top', () => {
      const lone = tarballOf({ 'ok.sh': CLEAN });
      expect(runUnpack(lone.root, lone.tarball)).toEqual({ status: 0, output: '' });
      expect(existsSync(join(lone.checkout, 'ok.sh'))).toBe(true);

      const newline = tarballOf({ 'a\nb.sh': EVAL, 'src/ok.sh': CLEAN });
      expect(runUnpack(newline.root, newline.tarball)).toEqual({ status: 0, output: '' });
      expect(existsSync(join(newline.checkout, 'a\nb.sh'))).toBe(true);
      expectEvals(newline.root, 1);
    }, 120_000);

    it.each<[string, Record<string, string>]>([
      [
        'a wrapped directory beside a sibling',
        { 'proj-abc123/bin/deploy': NO_SHEBANG_EVAL, '__MACOSX/x': '' },
      ],
      ['several directories', { 'bin/deploy': NO_SHEBANG_EVAL, 'src/ok.sh': CLEAN }],
      ['a lone bin', { 'bin/deploy': NO_SHEBANG_EVAL }],
      ['nothing', {}],
    ])(
      'stops on %s, and the recipe then refuses to run',
      (_name, files) => {
        const { root, checkout, tarball } = tarballOf(files);
        expect(runUnpack(root, tarball)).toEqual({ status: 1, output: cannotTell });
        expect(existsSync(checkout)).toBe(false);
        expect(runPreflight(root).status).toBe(2);
        expect(runRecipe(root).status).toBe(1);
      },
      120_000,
    );

    it('stops on a lone link to a directory', () => {
      const { scratch, root, checkout, tree } = tarballOf({ 'x/ok.sh': CLEAN });
      const tarball = join(scratch, 'link.tar');
      rmSync(join(tree, 'x'), { recursive: true });
      symlinkSync(scratch, join(tree, 'link'));
      expect(runIn(tree, 'tar', ['-cf', tarball, 'link']).status).toBe(0);
      expect(runUnpack(root, tarball)).toEqual({ status: 1, output: cannotTell });
      expect(existsSync(checkout)).toBe(false);
    }, 120_000);

    it('stops on an existing checkout, because mv would put the code inside it', () => {
      const { root, checkout, tarball } = tarballOf({
        'ok.sh': CLEAN,
        'bin/deploy': NO_SHEBANG_EVAL,
      });
      mkdirSync(checkout);
      expect(runUnpack(root, tarball)).toEqual({ status: 1, output: 'checkout already exists\n' });
      expect(readdirSync(checkout)).toEqual([]);
      expect(existsSync(join(root, 'unpacked'))).toBe(false);
    }, 120_000);

    it('stops when tar fails partway', () => {
      const { root, checkout, scratch, tarball } = tarballOf({
        'proj/ok.sh': CLEAN,
        'proj/big.sh': `${CLEAN}# ${'x'.repeat(20_000)}\n`,
      });
      const cut = join(scratch, 'cut.tar');
      writeFileSync(cut, readFileSync(tarball).subarray(0, 5000));
      expect(runUnpack(root, cut).status).not.toBe(0);
      expect(existsSync(checkout)).toBe(false);
    }, 120_000);

    it('unpacked by hand into the checkout, a wrapped tarball is the hazard the check refuses', () => {
      const { root, checkout, tarball } = tarballOf(
        { 'proj-abc123/ok.sh': CLEAN, 'proj-abc123/bin/deploy': NO_SHEBANG_EVAL },
        ['proj-abc123'],
      );
      mkdirSync(checkout);
      expect(runIn(root, 'tar', ['-xf', tarball, '-C', 'checkout']).status).toBe(0);
      expect(withoutWrapGuard).not.toBe(preflight);
      expect(runRecipe(root)).toEqual({ status: 0, output: '' });
      expect(runIn(root, 'bash', ['-e', '-c', withoutWrapGuard])).toEqual({
        status: 0,
        output: '',
      });
      expect(runPreflight(root)).toEqual({ status: 2, output: oneDirectory });
    }, 120_000);

    it('a clone of the same commit reports the eval', () => {
      const { scratch, root, checkout } = makeWorkspace();
      rmSync(checkout, { recursive: true });
      const repo = commitRepo(scratch, 'repo', {
        'ok.sh': CLEAN,
        'bin/deploy': NO_SHEBANG_EVAL,
      });
      git(root, ['clone', '-q', `file://${repo}`, 'checkout']);
      expect(runPreflight(root)).toEqual({ status: 0, output: '' });
      expectEvals(root, 1);
    }, 120_000);

    it('a clone of a repository that is one directory is not refused', () => {
      const { scratch, root, checkout } = makeWorkspace();
      rmSync(checkout, { recursive: true });
      const repo = commitRepo(scratch, 'one-directory', { 'bin/deploy': CLEAN });
      git(root, ['clone', '-q', `file://${repo}`, 'checkout']);
      expect(runPreflight(root)).toEqual({ status: 0, output: '' });
      expect(runRecipe(root)).toEqual({ status: 0, output: '' });
    }, 120_000);

    it('a clone with nothing checked out gets a message that is true of it', () => {
      const { scratch, root, checkout } = makeWorkspace();
      rmSync(checkout, { recursive: true });
      const repo = commitRepo(scratch, 'repo', { 'ok.sh': CLEAN });
      git(root, ['clone', '-q', '--no-checkout', `file://${repo}`, 'checkout']);
      expect(runPreflight(root)).toEqual({ status: 2, output: oneDirectory });
    }, 120_000);

    it.each(['proj\nabc123', 'proj\n', '\nproj'])(
      'the check refuses a single directory whose name holds a newline: %j',
      (name) => {
        const { root, checkout } = makeWorkspace();
        put(join(checkout, name), { 'ok.sh': CLEAN, 'bin/deploy': EVAL });
        expect(runPreflight(root)).toEqual({ status: 2, output: oneDirectory });
      },
      120_000,
    );

    it('the check does not refuse a single file whose name holds a newline', () => {
      const { root, checkout } = makeWorkspace();
      put(checkout, { 'a\nb.sh': CLEAN });
      expect(runPreflight(root)).toEqual({ status: 0, output: '' });
    }, 120_000);

    it('the check does not refuse one file, or more than one entry', () => {
      const { root, checkout } = makeWorkspace();
      put(checkout, { 'ok.sh': CLEAN });
      expect(runPreflight(root)).toEqual({ status: 0, output: '' });
      put(checkout, { 'a/x.sh': CLEAN });
      expect(runPreflight(root)).toEqual({ status: 0, output: '' });
    }, 120_000);
  });

  it("the page's clone line gives the layout the recipe wants", () => {
    const { scratch, root, checkout } = makeWorkspace();
    rmSync(checkout, { recursive: true });
    const repo = commitRepo(scratch, 'honest', { 'ok.sh': CLEAN, 'bin/deploy': CLEAN });
    const url = `file://${repo}`;
    expect(runIn(root, 'bash', ['-e', '-c', cloneLine.replace('URL', url)]).status).toBe(0);
    expect(runPreflight(root)).toEqual({ status: 0, output: '' });
    expect(runRecipe(root)).toEqual({ status: 0, output: '' });
  }, 120_000);

  it('says what the guards do and do not cover', () => {
    const prose = fromYourSide.replace(/\s+/g, ' ');
    expect(prose).toContain(
      "Neither that directory nor any of its parents may be inside the contributor's files",
    );
    expect(prose).toContain('The first guard refuses anything else in `job-directory`');
    expect(prose).toContain(
      'The second guard refuses a `node_modules` in `job-directory` or any parent',
    );
    expect(prose).not.toContain('all resolve in `job-directory`');
  });
});

describe('the check before the lint (issue #224)', () => {
  /** Scripts the policy's `files` patterns miss, each with a shell shebang and an `eval`. */
  const hiddenScripts = ['ci/run', 'deploy', 'build.SH', 'x.zsh', 'script.sh.txt', 'bin/sub/run'];

  it('the file patterns are the contributor’s to step around, and the recipe says nothing', () => {
    const { root, checkout } = makeWorkspace();
    put(checkout, { 'ok.sh': CLEAN });
    for (const name of hiddenScripts) put(checkout, { [name]: EVAL });
    const result = runRecipe(root);
    expect(result.output).not.toContain('sh/no-eval');
    // bin/sub/run is deeper than the policy's `checkout/bin/?*`.
    expect(result).toEqual({ status: 0, output: '' });
  }, 120_000);

  it('names every unlinted shell script and passes a checkout the patterns cover', () => {
    const { root, checkout } = makeWorkspace();
    put(checkout, { 'ok.sh': CLEAN, 'bin/deploy': CLEAN, 'notes.txt': 'hello\n' });
    put(checkout, { 'tool.py': '#!/usr/bin/env python3\nprint(1)\n' });
    expect(runPreflight(root)).toEqual({ status: 0, output: '' });

    for (const name of hiddenScripts) put(checkout, { [name]: EVAL });
    const result = runPreflight(root);
    expect(result.status).toBe(1);
    expect(namedByCheck(result.output)).toEqual(
      hiddenScripts.map((name) => `checkout/${name}`).sort(),
    );
  }, 120_000);

  it.each([
    '#!/bin/bash',
    '#!/bin/sh',
    '#!/bin/dash',
    '#!/bin/ksh',
    '#!/bin/ash',
    '#!/bin/zsh',
    '#!/bin/mksh',
    '#!/bin/fish',
    '#!/bin/rbash',
    '#!/usr/local/bin/bash-5.2',
    '#!/usr/bin/env bash',
    '#!/bin/env bash',
    '#!/usr/bin/env -S bash -e',
    '#!/usr/bin/env -i bash',
    '#!/usr/bin/env FOO=1 bash',
    '#!/bin/busybox sh',
    '#! /bin/bash',
    '#!\t/bin/bash',
    '#!/bin/bash\r',
    '#!/bin/bash -e',
    `#!${' '.repeat(400)}/bin/bash`,
    '#!/nix/store/abc-bash-5.2/bin/bash',
    '#!/usr/bin/env -S "bash"',
    "#!/usr/bin/env -S 'bash'",
    '#!/usr/bin/env -S "bash" -e',
    '#!/usr/bin/env -S bash\\_-e',
    '#!/bin/bash#x',
    '#!/bin/BASH',
    '#!/usr/bin/env BASH',
    '#!/usr/bin/env nix-shell',
    '#!/usr/local/bin/publish',
  ])(
    'names an unmatched file whose shebang is %j',
    (shebang) => {
      const { root, checkout } = makeWorkspace();
      put(checkout, { tool: `${shebang}\neval "$x"\n` });
      expect(namedByCheck(runPreflight(root).output)).toEqual(['checkout/tool']);
    },
    120_000,
  );

  it('names a shebang holding a byte that is invalid in the locale', () => {
    const { root, checkout } = makeWorkspace();
    writeFileSync(
      join(checkout, 'tool'),
      Buffer.concat([
        Buffer.from('#!/usr/bin/env -S A='),
        Buffer.from([0xff]),
        Buffer.from(' bash\n'),
      ]),
    );
    const result = runIn(root, 'bash', ['-e', '-c', preflight], { LC_ALL: 'en_US.UTF-8' });
    expect(namedByCheck(result.output)).toEqual(['checkout/tool']);
  }, 120_000);

  it('a file whose shebang lacks `sh`, or with no shebang, is not named: the check is not complete', () => {
    const { root, checkout } = makeWorkspace();
    put(checkout, {
      deploy: 'eval "$x"\n',
      helper: '#!/usr/bin/env python3\nprint(1)\n',
      wrapper: '#!/usr/local/bin/run-this\neval "$x"\n',
    });
    expect(runPreflight(root)).toEqual({ status: 0, output: '' });
    expect(runRecipe(root).status).toBe(2);
  }, 120_000);

  it('does not call a linted script under bin/ unlinted', () => {
    const { root, checkout } = makeWorkspace();
    put(checkout, { 'ok.sh': CLEAN, 'bin/sub/x.sh': EVAL });
    expect(runPreflight(root)).toEqual({ status: 0, output: '' });
    const result = runRecipe(root);
    expect(result.status).toBe(1);
    expect(result.output).toContain('sh/no-eval');
  }, 120_000);

  it('looks under every directory named node_modules, and fails on a symlink there', () => {
    const { root, checkout } = makeWorkspace();
    put(root, { 'outside.txt': 'hello\n' });
    put(checkout, {
      'ok.sh': CLEAN,
      'node_modules/x/run': EVAL,
      'tools/node_modules/y/run': EVAL,
    });
    symlinkSync(join(root, 'outside.txt'), join(checkout, 'node_modules', 'link.sh'));
    symlinkSync(join(root, 'outside.txt'), join(checkout, 'tools', 'node_modules', 'link'));
    const result = runPreflight(root);
    expect(result.status).toBe(1);
    expect(namedByCheck(result.output)).toEqual([
      'checkout/node_modules/x/run',
      'checkout/tools/node_modules/y/run',
    ]);
    expect(namedByCheck(result.output, 'symlink, special or unreadable file: ')).toEqual([
      'checkout/node_modules/link.sh',
      'checkout/tools/node_modules/link',
    ]);
  }, 120_000);

  it('fails on node_modules or .git as a symlink, and skips only a real top-level .git', () => {
    const { root, checkout } = makeWorkspace();
    put(root, { 'outside/x': 'hello\n' });
    put(checkout, { 'ok.sh': CLEAN });
    symlinkSync(join(root, 'outside'), join(checkout, 'node_modules'));
    symlinkSync(join(root, 'outside', 'x'), join(checkout, '.git'));
    expect(
      namedByCheck(runPreflight(root).output, 'symlink, special or unreadable file: '),
    ).toEqual(['checkout/.git', 'checkout/node_modules']);

    const second = makeWorkspace();
    put(second.checkout, {
      'ok.sh': CLEAN,
      '.git/hooks/pre-commit': EVAL,
    });
    expect(runPreflight(second.root)).toEqual({ status: 0, output: '' });
    put(second.checkout, { 'vendored/.git/hooks/pre-commit': EVAL });
    expect(namedByCheck(runPreflight(second.root).output)).toEqual([
      'checkout/vendored/.git/hooks/pre-commit',
    ]);
  }, 120_000);

  it('the lint and the check both skip the clone repository data, and only at the top level', () => {
    const { scratch, root, checkout } = makeWorkspace();
    rmSync(checkout, { recursive: true });
    const repo = commitRepo(scratch, 'honest', { 'ok.sh': CLEAN });
    git(repo, ['checkout', '-q', '-b', 'fix/deploy.sh']);
    git(root, ['clone', '-q', `file://${repo}`, 'checkout']);
    expect(existsSync(join(checkout, '.git', 'refs', 'heads', 'fix', 'deploy.sh'))).toBe(true);
    expect(runPreflight(root)).toEqual({ status: 0, output: '' });
    expect(runRecipe(root)).toEqual({ status: 0, output: '' });

    // A branch name is not a reason to fail, which is what ESLint's default ignore alone gives.
    const unignored = 'without-git-ignore.config.mjs';
    writeFileSync(join(root, 'policy', unignored), `${withoutGitIgnore}\n`);
    const withoutIt = runIn(root, 'bash', [
      '-c',
      recipeLint.replace('policy/eslint.config.mjs', `policy/${unignored}`),
    ]);
    expect(withoutIt.status).toBe(1);
    expect(withoutIt.output).toContain(join(checkout, '.git', 'refs', 'heads', 'fix', 'deploy.sh'));

    // Only a tarball can put files of its own in the top-level one, and both skip them.
    const tarballed = makeWorkspace();
    put(tarballed.checkout, { 'ok.sh': CLEAN, '.git/run.sh': EVAL });
    expect(runPreflight(tarballed.root)).toEqual({ status: 0, output: '' });
    expect(runRecipe(tarballed.root)).toEqual({ status: 0, output: '' });

    // A nested .git is the contributor's to commit, so both still look inside it.
    put(checkout, { 'vendored/.git/x.sh': EVAL });
    const nested = runRecipe(root);
    expect(nested.status).toBe(1);
    expect(nested.output).toContain(join('vendored', '.git', 'x.sh'));
  }, 120_000);

  it('fails on a file it cannot read', () => {
    const { root, checkout } = makeWorkspace();
    put(checkout, { 'ok.sh': CLEAN, deploy: EVAL });
    chmodSync(join(checkout, 'deploy'), 0o000);
    // As root the file is readable, and the check names it for its shebang instead.
    const result = runPreflight(root);
    expect(result.status).toBe(1);
    expect(result.output).toContain('checkout/deploy');
    expect(runRecipe(root)).toEqual({ status: 0, output: '' });
  }, 120_000);

  it('a directory it cannot read does not fail the check, and the recipe exits 2 on it', () => {
    // Root reads everything, so this has nothing to show there.
    if (process.getuid?.() === 0) return;
    const { root, checkout } = makeWorkspace();
    put(checkout, { 'ok.sh': CLEAN, 'd/evil.sh': EVAL });
    chmodSync(join(checkout, 'd'), 0o000);
    try {
      const check = runPreflight(root);
      expect(check.status).toBe(0);
      expect(check.output).toContain('checkout/d');
      expect(runRecipe(root).status).toBe(2);
    } finally {
      chmodSync(join(checkout, 'd'), 0o755);
    }
  }, 120_000);

  it.each([
    ['is missing', () => undefined],
    [
      'is a link',
      (root: string) => {
        symlinkSync(join(root, 'policy'), join(root, 'checkout'));
      },
    ],
    [
      'is a file',
      (root: string) => {
        writeFileSync(join(root, 'checkout'), 'x\n');
      },
    ],
  ])(
    'exits 2 when checkout %s',
    (_name, arrange) => {
      const { root, checkout } = makeWorkspace();
      rmSync(checkout, { recursive: true });
      arrange(root);
      expect(runPreflight(root)).toEqual({ status: 2, output: 'no checkout directory here\n' });
    },
    120_000,
  );

  it('exits 2 when run from inside the checkout', () => {
    const { checkout } = makeWorkspace();
    put(checkout, { deploy: EVAL });
    expect(runPreflight(checkout)).toEqual({ status: 2, output: 'no checkout directory here\n' });
  }, 120_000);

  describe('the name checkout', () => {
    const renamed = (text: string): string => text.replaceAll('checkout', 'src');
    /** A job directory whose code is in `src`, with a script in `bin/` holding an `eval`. */
    function renamedWorkspace() {
      const workspace = makeWorkspace();
      put(workspace.checkout, { 'ok.sh': CLEAN, 'bin/deploy': EVAL });
      renameSync(workspace.checkout, join(workspace.root, 'src'));
      return workspace;
    }

    it('left behind in files, the lint and the check both pass a script in bin/ silently', () => {
      const { root } = renamedWorkspace();
      expect(runIn(root, 'bash', ['-e', '-c', renamed(preflight)])).toEqual({
        status: 0,
        output: '',
      });
      expect(runIn(root, 'bash', ['-e', '-c', renamed(recipe)])).toEqual({ status: 0, output: '' });
    }, 120_000);

    it('changed everywhere, the script in bin/ is linted', () => {
      const { root, policy } = renamedWorkspace();
      writeFileSync(join(policy, 'eslint.config.mjs'), `${renamed(policyConfig)}\n`);
      expect(runIn(root, 'bash', ['-e', '-c', renamed(preflight)]).status).toBe(0);
      const result = runIn(root, 'bash', ['-e', '-c', renamed(recipe)]);
      expect(result.status).toBe(1);
      expect(result.output).toContain('sh/no-eval');
    }, 120_000);

    it('changed only in the recipe argument, or nested, the check and the recipe stop', () => {
      const { root } = renamedWorkspace();
      const lastArgument = recipe.replace(/checkout$/, 'src');
      expect(lastArgument).not.toBe(recipe);
      expect(runPreflight(root).status).toBe(2);
      expect(runIn(root, 'bash', ['-e', '-c', lastArgument]).status).toBe(1);

      mkdirSync(join(root, 'sub'));
      renameSync(join(root, 'src'), join(root, 'sub', 'checkout'));
      expect(runPreflight(root).status).toBe(2);
      const nested = recipe.replace(/checkout$/, 'sub/checkout');
      expect(runIn(root, 'bash', ['-e', '-c', nested]).status).toBe(1);
    }, 120_000);

    it('left behind in the find, the check passes silently, as the page warns', () => {
      const { root } = renamedWorkspace();
      const check = renamed(preflight).replace(
        'find src -path src/.git',
        'find checkout -path src/.git',
      );
      expect(check).not.toBe(renamed(preflight));
      const result = runIn(root, 'bash', ['-e', '-c', check]);
      expect(result.status).toBe(0);
      expect(result.output).toContain('find');
    }, 120_000);

    it('the page says which places must change together', () => {
      expect(whichFiles.replace(/\s+/g, ' ')).toContain(
        "The policy's `files`, the `case` and the `find` must change together",
      );
    });
  });

  it('fails on a named pipe without reading it', () => {
    const { root, checkout } = makeWorkspace();
    put(checkout, { 'ok.sh': CLEAN });
    expect(runIn(root, 'bash', ['-c', 'mkfifo checkout/f.sh']).status).toBe(0);
    const result = runPreflight(root);
    expect(result.status).toBe(1);
    expect(namedByCheck(result.output, 'symlink, special or unreadable file: ')).toEqual([
      'checkout/f.sh',
    ]);
  }, 120_000);

  it('prints a hostile file name escaped', () => {
    const { root, checkout } = makeWorkspace();
    put(checkout, { [`a\u001b[2Kb\nnot linted: nothing`]: EVAL });
    const raw = spawnSync('bash', ['-e', '-c', preflight], { cwd: root, encoding: 'utf8' });
    expect(raw.status).toBe(1);
    expect(raw.stderr).not.toContain('\u001b');
    expect(raw.stderr.trimEnd().split('\n')).toHaveLength(1);
  }, 120_000);

  it('pasted above the recipe in one script, the lint still runs', () => {
    const { root, checkout } = makeWorkspace();
    const job = `${preflight}\n${recipe}\n`;
    put(checkout, { 'evil.sh': EVAL });
    const result = runIn(root, 'bash', ['-e', '-c', job]);
    expect(result.status).toBe(1);
    expect(result.output).toContain('sh/no-eval');

    // And when the check fails, the script stops there.
    put(checkout, { deploy: EVAL });
    const stopped = runIn(root, 'bash', ['-e', '-c', job]);
    expect(stopped.status).toBe(1);
    expect(stopped.output).toContain('not linted, but has a shell shebang: checkout/deploy');
    expect(stopped.output).not.toContain('sh/no-eval');

    // A clean checkout passes the whole script, with the options a CI shell commonly sets.
    const clean = makeWorkspace();
    put(clean.checkout, { 'ok.sh': CLEAN });
    expect(runIn(clean.root, 'bash', ['-eo', 'pipefail', '-c', job])).toEqual({
      status: 0,
      output: '',
    });
  }, 120_000);
});

describe('what the page says it does not cover (issue #224)', () => {
  /** The policy config with a declaration convention and the undeclared-commands rule added. */
  function withDeclarations(imports: string, prelude: string, convention: string): string {
    return policyConfig
      .replace('import sh from', `${prelude}\nimport sh${imports} from`)
      .replace(
        'extends: [sh.configs.recommended],\n',
        `extends: [sh.configs.recommended],\n    settings: { sh: { declarationConvention: ${convention} } },\n    rules: { 'sh/no-undeclared-commands': 'error' },\n`,
      );
  }

  it('states the limits a reader needs, and none of the claims that were false', () => {
    const prose = page.replace(/\s+/g, ' ');
    expect(prose).toContain('A clean lint is not evidence that a script is harmless.');
    expect(prose).toContain('that configuration can run commands');
    expect(prose).toContain('It can print what it likes and set the exit code.');
    expect(prose).toContain("`--cache-strategy content` doesn't help");
    expect(prose).toContain('The report contains the contributor');
    expect(prose).toContain('hung the run until it was killed');
    expect(prose).not.toContain('ESLint still takes the exit code from the real results');
    expect(prose).not.toContain('compares contents');
    expect(prose).not.toMatch(/\bI (looked|tested|ran)\b/);
  });

  it.each([
    ['another shell', 'bash -c "$1"\n'],
    ['a pipe into a shell', 'printf "%s" "$1" | bash\n'],
    ['a downloaded file', 'curl -o /tmp/i https://example.com/i\nbash /tmp/i\n'],
  ])(
    'a clean lint is not evidence of safety: code run through %s exits 0',
    (_name, body) => {
      const { root, checkout } = makeWorkspace();
      put(checkout, { 'a.sh': `${STRICT}${body}` });
      expect(runRecipe(root)).toEqual({ status: 0, output: '' });
    },
    120_000,
  );

  it('an honest repository can fail: default JavaScript and whatever is directly in bin/', () => {
    for (const [path, content] of [
      ['app.js', '// eslint-disable-next-line no-eval\nexport const x = 1;\n'],
      ['app.mjs', 'const x = <div />;\n'],
      ['app.cjs', 'const x = <div />;\n'],
      ['bin/tool', '#!/usr/bin/env python3\nprint(1) if True else (yield)\n'],
    ]) {
      const { root, checkout } = makeWorkspace();
      put(checkout, { 'ok.sh': CLEAN, [path]: content });
      expect(runRecipe(root).status, path).toBe(1);
    }
  }, 240_000);

  it('an honest repository can fail: any JavaScript or an empty file directly in bin/', () => {
    for (const [path, content] of [
      ['bin/tool.js', 'export const x = 1;\n'],
      ['bin/.gitkeep', ''],
    ]) {
      const { root, checkout } = makeWorkspace();
      put(checkout, { 'ok.sh': CLEAN, [path]: content });
      const result = runRecipe(root);
      expect(result.status, path).toBe(1);
      expect(result.output, path).toContain(join(checkout, path));
    }
  }, 240_000);

  it('a checkout with nothing to lint exits 2', () => {
    const { root, checkout } = makeWorkspace();
    put(checkout, { 'notes.txt': 'hello\n' });
    const result = runRecipe(root);
    expect(result.status).toBe(2);
    expect(result.output).toContain('all of the files matching the glob pattern');
  }, 120_000);

  it.each([
    ['case', 'A.sh', 'a.sh'],
    ['Unicode normal form', 'e\u0301.sh', '\u00e9.sh'],
  ])(
    'the lint sees the file system: names that differ only by %s collide where it folds them',
    (_difference, evalName, cleanName) => {
      const { scratch, root, checkout } = makeWorkspace();
      rmSync(checkout, { recursive: true });
      // Plumbing, because a file system that folds the names can't hold the two files to add them,
      // and git on macOS would otherwise rewrite the decomposed name to the composed one.
      const repo = join(scratch, 'colliding');
      mkdirSync(repo);
      const keepNames = ['-c', 'core.precomposeunicode=false'];
      git(repo, ['init', '-q', '-b', 'main', '.']);
      for (const [name, content] of [
        [evalName, EVAL],
        [cleanName, CLEAN],
      ]) {
        const blob = git(repo, ['hash-object', '-w', '--stdin'], content);
        git(repo, [...keepNames, 'update-index', '--add', '--cacheinfo', `100644,${blob},${name}`]);
      }
      git(repo, [...keepNames, 'commit', '-q', '-m', 'x']);
      expect(git(repo, [...keepNames, 'ls-tree', '-z', '--name-only', 'HEAD']).split('\0')).toEqual(
        expect.arrayContaining([evalName, cleanName]),
      );
      git(root, ['clone', '-q', `file://${repo}`, 'checkout']);
      const scripts = readdirSync(checkout).filter((name) => name !== '.git');
      const result = runRecipe(root);
      expect(runPreflight(root)).toEqual({ status: 0, output: '' });
      if (scripts.length === 1) {
        // The commit holds an `eval` that nothing on this machine linted.
        expect(result).toEqual({ status: 0, output: '' });
      } else {
        expect(scripts).toHaveLength(2);
        expect(result.status).toBe(1);
        expect(result.output).toContain('sh/no-eval');
      }
    },
    120_000,
  );

  it('a plain clone leaves a submodule unlinted; --recurse-submodules lints it', () => {
    const { scratch, root, checkout } = makeWorkspace();
    rmSync(checkout, { recursive: true });
    const inner = commitRepo(scratch, 'inner', { 'evil.sh': EVAL });
    const outer = commitRepo(scratch, 'outer', { 'ok.sh': CLEAN });
    const allowFile = ['-c', 'protocol.file.allow=always'];
    git(outer, [...allowFile, 'submodule', '--quiet', 'add', `file://${inner}`, 'vendor/mod']);
    git(outer, ['commit', '-q', '-m', 'submodule']);

    git(root, ['clone', '-q', `file://${outer}`, 'checkout']);
    expect(readdirSync(join(checkout, 'vendor', 'mod'))).toEqual([]);
    expect(runPreflight(root)).toEqual({ status: 0, output: '' });
    expect(runRecipe(root)).toEqual({ status: 0, output: '' });

    rmSync(checkout, { recursive: true });
    git(root, [...allowFile, 'clone', '-q', '--recurse-submodules', `file://${outer}`, 'checkout']);
    const result = runRecipe(root);
    expect(result.status).toBe(1);
    expect(result.output).toContain(join('vendor', 'mod', 'evil.sh'));
  }, 120_000);

  it('export-ignore keeps a file out of a tarball that a clone of the same commit holds', () => {
    const { scratch, root, checkout } = makeWorkspace();
    rmSync(checkout, { recursive: true });
    const repo = commitRepo(scratch, 'attributes', {
      'ok.sh': CLEAN,
      'hide.sh': EVAL,
      '.gitattributes': 'hide.sh export-ignore\n',
    });
    const tarball = join(scratch, 'archive.tar');
    git(repo, ['archive', '-o', tarball, 'HEAD']);

    mkdirSync(checkout);
    expect(runIn(root, 'tar', ['-xf', tarball, '-C', 'checkout']).status).toBe(0);
    expect(existsSync(join(checkout, 'hide.sh'))).toBe(false);
    expect(runRecipe(root)).toEqual({ status: 0, output: '' });

    rmSync(checkout, { recursive: true });
    git(root, ['clone', '-q', `file://${repo}`, 'checkout']);
    const result = runRecipe(root);
    expect(result.status).toBe(1);
    expect(result.output).toContain('sh/no-eval');
  }, 120_000);

  it('the report prints a hostile file name as it is, and the exit code ignores it', () => {
    const { root, checkout } = makeWorkspace();
    const name = 'x\n\n0 problems: all good\n.sh';
    put(checkout, { [name]: EVAL });
    const result = runRecipe(root);
    expect(result.status).toBe(1);
    expect(result.output).toContain('0 problems: all good');
  }, 120_000);

  it('noInlineConfig does not cover commentPragma: the declaring script gets no reports', () => {
    const workspace = makeWorkspace();
    put(workspace.checkout, { 'a.sh': undeclaredScript, 'b.sh': selfDeclaredScript });
    const reports = (config: string, file: string) =>
      lint(workspace, config, 'declared.config.mjs')
        .filter((f) => f.file === file && f.ruleId === 'sh/no-undeclared-commands')
        .map((f) => f.message.split(' ')[0]);

    const pragma = withDeclarations(', { commentPragma }', '', 'commentPragma');
    expect(pragma).toContain('noInlineConfig: true');
    expect(reports(pragma, 'a.sh')).toEqual(["'curl'", "'sh'"]);
    expect(reports(pragma, 'b.sh')).toEqual([]);

    // The page's alternative: the declarations come from the policy, so the header is just a comment.
    const snippet = policyDeclarationsSnippet.replace(/^\/\/ policy.*\n/, '');
    const fromPolicy = withDeclarations('', snippet, 'policyDeclarations');
    expect(reports(fromPolicy, 'a.sh')).toEqual(["'curl'", "'sh'"]);
    expect(reports(fromPolicy, 'b.sh')).toEqual(["'curl'", "'sh'"]);
  }, 120_000);

  it('a relative sidecar path resolves in the job directory; only a path into the checkout reads it', () => {
    const workspace = makeWorkspace();
    // The shape of the example pack's `sidecarCommands(path)`: the file is read when the config
    // loads, and a relative path resolves against the working directory.
    const sidecar = `
import { readFileSync } from 'node:fs';
const sidecarCommands = (path) => {
  const names = readFileSync(path, 'utf8').split(/\\s+/).filter(Boolean);
  return { declaredCommands: () => names.map((name) => ({ kind: 'file', name, path })) };
};
`;
    const config = (path: string) =>
      withDeclarations('', sidecar, `sidecarCommands(${JSON.stringify(path)})`);
    const undeclared = (path: string, name: string) =>
      lint(workspace, config(path), name).filter((f) => f.ruleId === 'sh/no-undeclared-commands');
    put(workspace.checkout, { 'a.sh': undeclaredScript, 'commands.txt': 'curl\nsh\n' });
    const outside = join(workspace.root, 'policy', 'commands.txt');
    writeFileSync(outside, 'jq\n');

    // No commands.txt in the job directory: the config fails to load, whatever the checkout holds.
    writeFileSync(join(workspace.policy, 'relative.config.mjs'), `${config('commands.txt')}\n`);
    const missing = runIn(workspace.root, policyPaths(workspace.policy).eslint, [
      '--config',
      'policy/relative.config.mjs',
      'checkout',
    ]);
    expect(missing.status).toBe(2);

    expect(undeclared('checkout/commands.txt', 'into-checkout.config.mjs')).toEqual([]);
    expect(undeclared(outside, 'absolute.config.mjs')).toHaveLength(2);
  }, 120_000);

  it('a file symlink in the checkout is linted and leaks; a directory link is not followed', () => {
    const workspace = makeWorkspace();
    const outsideDir = join(workspace.root, 'outside');
    put(outsideDir, {
      'secret.txt': 'if then fi fi\n',
      'other.sh': `${STRICT}cd $TARGET_DIR_NAME\n`,
      'subst.sh': `${STRICT}rm $(ls SECRET_FILE_NAME)\n`,
      'dir/z.sh': EVAL,
    });
    put(workspace.checkout, { 'ok.sh': CLEAN });
    symlinkSync(join(outsideDir, 'secret.txt'), join(workspace.checkout, 'leak.sh'));
    symlinkSync(join(outsideDir, 'other.sh'), join(workspace.checkout, 'link.sh'));
    symlinkSync(join(outsideDir, 'subst.sh'), join(workspace.checkout, 'subst.sh'));
    symlinkSync(join(outsideDir, 'secret.txt'), join(workspace.checkout, 'leak.js'));
    symlinkSync(join(outsideDir, 'dir'), join(workspace.checkout, 'linkdir'));

    const findings = lint(workspace, policyConfig);
    expect(findings.filter((f) => f.file === 'leak.js')).toEqual([
      expect.objectContaining({ ruleId: null, severity: 2, line: 1 }),
    ]);
    expect(findings.filter((f) => f.file === 'leak.sh')).toEqual([
      expect.objectContaining({
        ruleId: null,
        severity: 2,
        line: 1,
        message: 'Parsing error: `if` must be followed by a statement list',
      }),
    ]);
    expect(findings.filter((f) => f.file === 'link.sh').map((f) => f.message)).toEqual([
      expect.stringContaining('Unquoted `$TARGET_DIR_NAME`'),
    ]);
    expect(findings.filter((f) => f.file === 'subst.sh').map((f) => f.message)).toEqual([
      expect.stringContaining('ls SECRET_FILE_NAME'),
    ]);
    expect(findings.filter((f) => f.file.startsWith('linkdir'))).toEqual([]);

    // The page's check rejects them.
    const preflightResult = runPreflight(workspace.root);
    expect(preflightResult.status).toBe(1);
    expect(preflightResult.output).toContain('checkout/leak.sh');
    expect(preflightResult.output).toContain('checkout/linkdir');
  }, 120_000);

  it.each([
    ['dir-link.sh', 'dir', 2],
    ['dir-link.js', 'dir', 2],
    ['dir-link', 'dir', 0],
    ['dangling.sh', 'no-such-file', 2],
    ['dangling.js', 'no-such-file', 2],
    ['dangling', 'no-such-file', 0],
  ])(
    'a symlink %s to %s exits %i from the recipe, and the check rejects it',
    (link, target, status) => {
      const { scratch, root, checkout } = makeWorkspace();
      put(scratch, { 'dir/x': 'hello\n' });
      put(checkout, { 'ok.sh': CLEAN });
      symlinkSync(join(scratch, target), join(checkout, link));
      expect(runRecipe(root).status).toBe(status);
      expect(
        namedByCheck(runPreflight(root).output, 'symlink, special or unreadable file: '),
      ).toEqual([`checkout/${link}`]);
    },
    120_000,
  );

  it('linting does not execute the scripts under review', () => {
    const { root, checkout } = makeWorkspace();
    const marker = (name: string): string => join(root, `RAN-${name}`);
    put(checkout, {
      'inc.sh': `touch ${marker('source')}\n`,
      'bin/run': `${STRICT}touch ${marker('top')}\necho $(touch ${marker('subst')})\ncat <(touch ${marker('procsub')})\neval "touch ${marker('eval')}"\nsource ./inc.sh\n`,
      'a.sh': `${STRICT}touch ${marker('top-a')}\neval "touch ${marker('eval-a')}"\n`,
    });
    const result = runRecipe(root);
    expect(result.output).toContain('sh/no-eval');
    for (const name of ['source', 'top', 'subst', 'procsub', 'eval', 'top-a', 'eval-a']) {
      expect(existsSync(marker(name)), name).toBe(false);
    }
  }, 120_000);
});
