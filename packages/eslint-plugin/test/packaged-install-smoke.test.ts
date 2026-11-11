/**
 * Packaged-install smoke test (UAT layer) for
 * https://github.com/mike-north/eslint-sh/issues/61: the custom-rule
 * tutorial's shipped example (`docs/examples/no-rm-rf-rule.mjs`) must be
 * copy-paste-runnable in the exact environment the tutorial targets — a
 * default `npm init -y` (CommonJS, no `"type": "module"`) project that has
 * installed only `@eslint-sh/eslint-plugin` (no separate `sh-ast` install).
 *
 * This is a real subprocess pipeline, not a hand-built approximation of
 * one: `npm pack` the real tarball, `npm init -y` + `npm install` it (plus
 * `eslint`) into a fresh temp directory, copy both example files out of the
 * *installed* package verbatim (exactly as the tutorial instructs), and run
 * the real `eslint` CLI binary against fixture scripts.
 *
 * Before the fix (plain `.js` importing `sh-analysis`, `no-rm-rf-rule.js`
 * unrenamed), this suite fails: Node's CommonJS loader rejects the shipped
 * file's `import` statement with `SyntaxError: Cannot use import statement
 * outside a module` and `eslint` exits 2 — verified manually before adding
 * this test by packing a pre-fix build and running the same steps below,
 * reproducing that exact crash. After the fix (`.mjs` extension,
 * word resolution supplied by `context.sourceCode`), the rule
 * loads, fires on `rm -rf`, and stays silent on a clean script.
 *
 * It also backs criterion 2 of https://github.com/mike-north/eslint-sh/issues/111: in the same
 * installed project, a rule author's direct `sh-ast` and `sh-analysis` imports must resolve to the very
 * modules the installed plugin's language imports, not merely equal-looking copies.
 *
 * Criterion → test mapping:
 *   - "install only @eslint-sh/eslint-plugin into a default CommonJS
 *     project, copy both example files verbatim, run eslint" -> the
 *     `beforeAll` setup below (real `npm pack`/`npm install`/file copy).
 *   - "the rule FIRES (and does not fire on a clean script)" ->
 *     `describe('the rule fires through a real packaged install')`.
 *   - issue #111 criterion 2 (same instance, from the packed tarball) ->
 *     `describe('direct sh-ast and sh-analysis imports share the installed language's instances')`.
 *
 * @see ../docs/custom-rule-tutorial.md — the tutorial this suite backs
 * @see ../docs/examples/no-rm-rf-rule.mjs — the shipped, canonical rule module
 * @see ../docs/examples/eslint.config.mjs — the shipped, canonical flat config
 * @see https://docs.npmjs.com/cli/v10/commands/npm-pack — `--json` output shape
 * @see https://nodejs.org/api/packages.html#subpath-exports — how the subpaths resolve
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assertCandidatePackage,
  readCandidateReceipt,
  resolveCandidatePackage,
} from './candidate/receipt.js';

import { candidateDependencyOverrides } from './candidate/dependencies.js';

/** Package under test; the temporary installation must consume its actual packed distribution. */
const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..');
/** Explicit configuration distinguishes candidate acceptance from the ordinary registry baseline. */
const candidateReceiptPath = process.env.SH_AST_CANDIDATE_RECEIPT;

interface NpmPackEntry {
  readonly filename: string;
}

let projectDir: string;

/**
 * Runs inside the installed project. It imports the subpaths by their public specifiers, then
 * imports `sh-ast` and `sh-analysis` exactly as the installed plugin's language module
 * resolves them, and reports whether each pair is the same module (same function identities).
 */
const SYNTAX_IDENTITY_PROBE = `import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const languageFile = createRequire(import.meta.url)
    .resolve('@eslint-sh/eslint-plugin')
    .replace(/index\\.js$/, 'language/shell-language.js');
const fromLanguage = createRequire(languageFile);
const languageSyntax = await import(pathToFileURL(fromLanguage.resolve('sh-ast')).href);
const languageAnalyze = await import(import.meta.resolve('sh-analysis', pathToFileURL(languageFile).href));
const syntax = await import('sh-ast');
const analyze = await import('sh-analysis');

console.log(
  JSON.stringify({
    printSyncIsFunction: typeof syntax.printSync === 'function',
    printSync: syntax.printSync === languageSyntax.printSync,
    walk: syntax.walk === languageSyntax.walk,
    enumerateCommands: analyze.enumerateCommands === languageAnalyze.enumerateCommands,
    defaultTransparentWrappers:
      analyze.DEFAULT_TRANSPARENT_WRAPPERS === languageAnalyze.DEFAULT_TRANSPARENT_WRAPPERS,
  }),
);
`;
let tarballAbsPath: string;

/**
 * Runs a real `eslint <file>` in `projectDir` using the project's own
 * locally-installed binary (not this repo's), and returns the exit status
 * plus combined output — the same thing a tutorial reader would see in
 * their terminal.
 */
function runEslint(fixture: string): { status: number | null; output: string } {
  const result = spawnSync(join(projectDir, 'node_modules', '.bin', 'eslint'), [fixture], {
    cwd: projectDir,
    encoding: 'utf8',
  });
  return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
}

describe('packaged-install smoke test: the custom-rule tutorial in a real npm init -y project', () => {
  beforeAll(() => {
    // Real `npm pack` (not --dry-run): produces the actual tarball a
    // consumer would `npm install`, including `docs/` per `files` in
    // package.json. `--ignore-scripts` skips `prepack` (`api-extractor
    // run`) so its own banner output doesn't precede the JSON payload this
    // parses — this test cares about the packed *runtime* JS/docs files,
    // not regenerating `dist/*.d.ts` (see `packed-artifact.test.ts`).
    const stdout = execFileSync('npm', ['pack', '--json', '--ignore-scripts'], {
      cwd: packageDir,
      encoding: 'utf8',
    });
    const jsonStart = stdout.indexOf('[');
    if (jsonStart === -1) {
      throw new Error(`npm pack --json produced no JSON array:\n${stdout}`);
    }
    const [packed] = JSON.parse(stdout.slice(jsonStart)) as [NpmPackEntry, ...NpmPackEntry[]];
    tarballAbsPath = join(packageDir, packed.filename);

    // A fresh, default `npm init -y` project: CommonJS, no "type": "module".
    projectDir = mkdtempSync(join(tmpdir(), 'eslint-sh-packaged-install-'));
    execFileSync('npm', ['init', '-y'], { cwd: projectDir, encoding: 'utf8' });

    // Override the plugin's transitive dependency without adding a direct sh-ast
    // dependency: the tutorial still proves word resolution is supplied by the plugin.
    // The receipt has already verified these tarball bytes before npm consumes them.
    const overrides = candidateDependencyOverrides();
    if (Object.keys(overrides).length > 0) {
      writeFileSync(
        join(projectDir, 'package.json'),
        JSON.stringify({
          name: 'eslint-sh-candidate-fixture',
          version: '1.0.0',
          private: true,
          overrides,
        }),
      );
    }

    // Install eslint (the tutorial's peer dependency) and the real,
    // packed @eslint-sh/eslint-plugin tarball — nothing else. In
    // particular, `sh-ast` is never installed directly here: this is the
    // reachability check: the plugin-supplied source instance resolves lint words
    // without relying on npm hoisting.
    execFileSync('npm', ['install', '--no-audit', '--no-fund', 'eslint@^10', tarballAbsPath], {
      cwd: projectDir,
      encoding: 'utf8',
    });

    // Copy both example files out of the *installed* package, verbatim,
    // exactly as docs/custom-rule-tutorial.md instructs — not a
    // reconstruction of their shape.
    const installedExamplesDir = join(
      projectDir,
      'node_modules',
      '@eslint-sh',
      'eslint-plugin',
      'docs',
      'examples',
    );
    copyFileSync(
      join(installedExamplesDir, 'no-rm-rf-rule.mjs'),
      join(projectDir, 'no-rm-rf-rule.mjs'),
    );
    copyFileSync(
      join(installedExamplesDir, 'eslint.config.mjs'),
      join(projectDir, 'eslint.config.mjs'),
    );

    writeFileSync(join(projectDir, 'syntax-identity.mjs'), SYNTAX_IDENTITY_PROBE);
    writeFileSync(join(projectDir, 'dirty.sh'), 'rm -rf "$BUILD_DIR"\n');
    // The copied example must retain invocation-wide short-option matching
    // after packing and installation, not just when imported from the source tree.
    writeFileSync(join(projectDir, 'separate-flags.sh'), 'rm -r -f build\n');
    writeFileSync(join(projectDir, 'single-flags.sh'), 'rm -r build\nrm -f build\n');
    writeFileSync(join(projectDir, 'clean.sh'), 'echo "building..."\nmkdir -p "$BUILD_DIR"\n');
  }, 180_000);

  afterAll(() => {
    if (tarballAbsPath) {
      rmSync(tarballAbsPath, { force: true });
    }
    if (projectDir) {
      rmSync(projectDir, { recursive: true, force: true });
    }
  });

  it.skipIf(!candidateReceiptPath)(
    'resolves the exact candidate in the installed plugin and lints synchronously on first use',
    () => {
      const receipt = readCandidateReceipt(candidateReceiptPath);
      const importer = join(
        projectDir,
        'node_modules',
        '@eslint-sh',
        'eslint-plugin',
        'dist',
        'index.js',
      );
      const resolved = assertCandidatePackage(receipt, resolveCandidatePackage(importer), false);
      const stdout = execFileSync(
        process.execPath,
        [
          '--experimental-strip-types',
          fileURLToPath(new URL('./candidate/cold-lint.mjs', import.meta.url)),
          importer,
          'installed',
        ],
        { encoding: 'utf8', env: process.env, timeout: 30_000 },
      );
      const observation: unknown = JSON.parse(stdout);
      expect(observation).toMatchObject({
        packageDir: resolved,
        tarballSha256: receipt.tarballSha256,
        firstLintSynchronous: true,
        operations: ['parse-with-positions', 'pos'],
        printedFix: {
          firstFixSynchronous: true,
          fixed: true,
          output: "printf '%s\\n' 'new 🎉'\n",
          arguments: ['printf', '%s\\n', 'new 🎉'],
          stableSecondPass: true,
          originalViewsUnchanged: true,
        },
      });
      console.info(`candidate installed receipt: ${stdout.trim()}`);
    },
    40_000,
  );

  describe('the rule fires through a real packaged install', () => {
    it('does not crash on load: eslint runs the copy-pasted example files without a module-type SyntaxError', () => {
      const { status, output } = runEslint('dirty.sh');

      // A `.js` example in a CommonJS project crashes with exit code 2
      // ("Cannot use import statement outside a module") — this is the
      // exact pre-fix failure this test exists to catch.
      expect(status).not.toBe(2);
      expect(output).not.toContain('Cannot use import statement outside a module');
    });

    it('fires the no-rm-rf rule on a script containing `rm -rf`', () => {
      const { status, output } = runEslint('dirty.sh');

      expect(status).toBe(1);
      expect(output).toContain('my-rules/no-rm-rf');
      expect(output).toContain('Avoid `rm -rf`');
    });

    it('fires on separate recursive and force flags in the installed example', () => {
      const { status, output } = runEslint('separate-flags.sh');

      expect(status).toBe(1);
      expect(output).toContain('my-rules/no-rm-rf');
      expect(output).toContain('Avoid `rm -rf`');
    });

    it('does not fire when either recursive or force is absent in the installed example', () => {
      const { status, output } = runEslint('single-flags.sh');

      expect(status).toBe(0);
      expect(output).not.toContain('my-rules/no-rm-rf');
    });

    it('does not fire on a clean script with no `rm -rf`/`rm -fr` invocation', () => {
      const { status, output } = runEslint('clean.sh');

      expect(status).toBe(0);
      expect(output).not.toContain('my-rules/no-rm-rf');
    });
  });

  describe("direct sh-ast and sh-analysis imports share the installed language's instances", () => {
    it('resolves direct syntax and analysis packages to the instances used by the language', () => {
      const stdout = execFileSync(
        process.execPath,
        ['--experimental-import-meta-resolve', 'syntax-identity.mjs'],
        {
          cwd: projectDir,
          encoding: 'utf8',
        },
      );

      expect(JSON.parse(stdout)).toEqual({
        printSyncIsFunction: true,
        printSync: true,
        walk: true,
        enumerateCommands: true,
        defaultTransparentWrappers: true,
      });
    });
  });
});
