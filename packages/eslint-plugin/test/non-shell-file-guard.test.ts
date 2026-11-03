/**
 * The non-shell file guard (https://github.com/mike-north/eslint-sh/issues/103).
 *
 * `sh.configs.recommended` has no `files` key, so a config that uses it bare
 * routes every file ESLint matches (JavaScript by default) through
 * `ShellLanguage`. For a file whose extension is on a fixed list of known
 * non-shell types, `ShellLanguage.parse` reports one dedicated fatal message
 * naming the misconfiguration instead of attempting a shell parse.
 *
 * The extension lists below are copied by hand from the issue's acceptance
 * criteria, not imported from the implementation.
 *
 * @see https://eslint.org/docs/latest/extend/languages#the-parse-method
 * @see https://eslint.org/docs/latest/use/configure/configuration-files#specifying-files-and-ignores
 * @see https://eslint.org/docs/latest/integrate/nodejs-api#eslint-class
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ESLint, Linter } from 'eslint';
import type { Linter as LinterNS } from 'eslint';
import { defineConfig } from 'eslint/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import sh from '../src/index.js';
import { ShellLanguage } from '../src/language/shell-language.js';

/** Criterion 1: the exact list of guarded extensions, with the file type each must be named as. */
const GUARDED: readonly (readonly [extension: string, fileType: string])[] = [
  ['.js', 'JavaScript'],
  ['.mjs', 'JavaScript'],
  ['.cjs', 'JavaScript'],
  ['.jsx', 'JavaScript (JSX)'],
  ['.ts', 'TypeScript'],
  ['.mts', 'TypeScript'],
  ['.cts', 'TypeScript'],
  ['.tsx', 'TypeScript (TSX)'],
  ['.json', 'JSON'],
  ['.jsonc', 'JSONC'],
  ['.json5', 'JSON5'],
  ['.md', 'Markdown'],
  ['.css', 'CSS'],
  ['.html', 'HTML'],
  ['.vue', 'Vue'],
  ['.svelte', 'Svelte'],
  ['.yml', 'YAML'],
  ['.yaml', 'YAML'],
];

/** Criterion 3: shell extensions that must never trigger the guard. */
const SHELL_EXTENSIONS = ['.sh', '.bash', '.zsh', '.ksh', '.mksh', '.bats'] as const;

/** The one-line fix the message must show (criterion 1: wrap the preset in an entry with `files`). */
const ONE_LINE_FIX = "{ files: ['**/*.sh'], extends: [sh.configs.recommended] }";

/** Valid shell; a real shell parse of it succeeds. */
const VALID_SHELL = 'echo ok\n';
/** Invalid shell (an `if` without `fi`); a real shell parse of it fails. */
const INVALID_SHELL = 'if true; then\n';
/** The JavaScript from the issue; a shell parse of it fails. */
const JS_SOURCE = 'if (a) { b(); }\n';

function parse(path: string, body: string) {
  return new ShellLanguage().parse(
    { path, physicalPath: path, body, bom: false },
    { languageOptions: { dialect: 'bash' } },
  );
}

/** Lints `code` as `filename` with `language: 'sh/sh'` scoped to exactly that file's name. */
function lintAsShell(code: string, filename: string): LinterNS.LintMessage[] {
  return new Linter().verify(code, [{ files: [filename], plugins: { sh }, language: 'sh/sh' }], {
    filename,
  });
}

function isGuardMessage(message: string): boolean {
  return message.includes('is being linted as shell');
}

describe('the guard: listed non-shell extensions fail without a shell parse (criterion 1)', () => {
  it.each(GUARDED)('%s returns the dedicated failure naming %s', (extension, fileType) => {
    const result = parse(`src/file${extension}`, JS_SOURCE);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toHaveLength(1);
    const [error] = result.errors;
    expect(error.message).toContain(`This ${fileType} file (${extension})`);
    expect(error.message).toContain('is being linted as shell');
    expect(error.message).toContain('Wrap the preset in an entry with files');
    expect(error.message).toContain(ONE_LINE_FIX);
  });

  it.each(GUARDED)(
    '%s fails with the guard even when the body is valid shell (no shell parse is attempted)',
    (extension) => {
      const result = parse(`file${extension}`, VALID_SHELL);

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.errors).toHaveLength(1);
      expect(isGuardMessage(result.errors[0].message)).toBe(true);
    },
  );

  it('matches the extension of the last path segment, for absolute and Windows-style paths too', () => {
    for (const path of ['/abs/project/index.js', 'C:\\project\\src\\index.js', 'a.dir/index.js']) {
      const result = parse(path, VALID_SHELL);
      expect(result.ok, path).toBe(false);
    }
  });
});

describe('placement: once per file, at 1:1, fatal (criterion 2)', () => {
  it.each(GUARDED)(
    'a %s file gets exactly one fatal message at line 1, column 1',
    (extension, fileType) => {
      // Multi-line, shell-invalid content: a shell parse would report elsewhere.
      const messages = lintAsShell('\n\nif (a) {\n  b();\n}\n', `index${extension}`);

      expect(messages).toHaveLength(1);
      const [message] = messages;
      expect(message.fatal).toBe(true);
      expect(message.severity).toBe(2);
      expect(message.line).toBe(1);
      expect(message.column).toBe(1);
      expect(message.message).toContain(`This ${fileType} file (${extension})`);
    },
  );
});

describe('shell files are untouched (criterion 3)', () => {
  it.each(SHELL_EXTENSIONS)('%s with valid shell lints clean', (extension) => {
    expect(lintAsShell(VALID_SHELL, `script${extension}`)).toEqual([]);
  });

  it.each(SHELL_EXTENSIONS)(
    '%s with invalid shell gets the normal shell parse error, not the guard',
    (extension) => {
      const messages = lintAsShell(INVALID_SHELL, `script${extension}`);

      expect(messages).toHaveLength(1);
      expect(isGuardMessage(messages[0].message)).toBe(false);
      expect(messages[0].message).toContain('must be followed by a statement list');
    },
  );

  it.each(['bin/deploy', 'scripts/release', '.bashrc'])(
    'extensionless %s goes through the shell parse',
    (filename) => {
      expect(lintAsShell(VALID_SHELL, filename)).toEqual([]);

      const messages = lintAsShell(INVALID_SHELL, filename);
      expect(messages).toHaveLength(1);
      expect(isGuardMessage(messages[0].message)).toBe(false);
      expect(messages[0].message).toContain('must be followed by a statement list');
    },
  );

  it.each(['run.txt', 'build.py', 'deploy.env', 'index.JS', 'notes.markdown'])(
    'unlisted extension %s goes through the shell parse',
    (filename) => {
      expect(lintAsShell(VALID_SHELL, filename)).toEqual([]);

      const messages = lintAsShell(INVALID_SHELL, filename);
      expect(messages).toHaveLength(1);
      expect(isGuardMessage(messages[0].message)).toBe(false);
      expect(messages[0].message).toContain('must be followed by a statement list');
    },
  );
});

/**
 * Criterion 4: a real `ESLint` run over a project directory holding
 * `index.js` and `a.sh`, the way `npx eslint .` sees it.
 */
describe('a mixed project, linted bare and then correctly (criterion 4)', () => {
  let projectDir: string;

  beforeAll(() => {
    projectDir = mkdtempSync(join(tmpdir(), 'eslint-sh-guard-'));
    writeFileSync(join(projectDir, 'index.js'), JS_SOURCE);
    // Shebang and strict mode keep the preset's own rules quiet on it.
    writeFileSync(
      join(projectDir, 'a.sh'),
      '#!/usr/bin/env bash\nset -euo pipefail\nif [[ "$1" == "foo" ]]; then echo matched; fi\n',
    );
  });

  afterAll(() => {
    rmSync(projectDir, { recursive: true, force: true });
  });

  function eslintFor(config: LinterNS.Config[]): ESLint {
    return new ESLint({ cwd: projectDir, overrideConfigFile: true, overrideConfig: config });
  }

  it('bare preset: index.js gets the guard message and a.sh is unmatched', async () => {
    const eslint = eslintFor(defineConfig([sh.configs.recommended]));
    const results = await eslint.lintFiles(['.']);

    // Only index.js is linted: a.sh matches no `files` pattern.
    expect(results.map((r) => r.filePath)).toEqual([join(projectDir, 'index.js')]);
    const [indexResult] = results;
    expect(indexResult.messages).toHaveLength(1);
    const [message] = indexResult.messages;
    expect(message.fatal).toBe(true);
    expect(message.line).toBe(1);
    expect(message.column).toBe(1);
    expect(message.message).toContain('This JavaScript file (.js) is being linted as shell');
    expect(message.message).toContain(ONE_LINE_FIX);

    // ESLint computes no config at all for a.sh.
    await expect(eslint.calculateConfigForFile('a.sh')).resolves.toBeUndefined();
  });

  it('files-wrapped preset: no guard message; index.js lints as JavaScript and a.sh as shell', async () => {
    const eslint = eslintFor(
      defineConfig([{ files: ['**/*.sh'], extends: [sh.configs.recommended] }]),
    );
    const results = await eslint.lintFiles(['.']);

    expect(results.map((r) => r.filePath).sort()).toEqual(
      [join(projectDir, 'a.sh'), join(projectDir, 'index.js')].sort(),
    );
    for (const result of results) {
      expect(result.messages, result.filePath).toEqual([]);
    }
  });
});
