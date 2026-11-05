/**
 * `sh.configs.recommended` — the files-less preset that bundles
 * `language: 'sh/sh'` (https://github.com/mike-north/eslint-sh/issues/78).
 *
 * Every scenario runs a real ESLint 10 `Linter` over the output of the real
 * `defineConfig` from `eslint/config`, so `extends` / `files` resolution is
 * ESLint's own, not a hand-built config array.
 *
 * The shell fixture uses `[[ ... ]]`, a construct JavaScript cannot parse,
 * and carries a shebang and strict mode, so the preset's own rules
 * (https://github.com/mike-north/eslint-sh/issues/101) find nothing in it.
 * Zero messages therefore proves the file went through `ShellLanguage`
 * rather than ESLint's default JavaScript language.
 *
 * @see https://eslint.org/docs/latest/use/configure/configuration-files#extending-configurations
 * @see https://eslint.org/docs/latest/use/configure/combine-configs
 * @see design/PACKAGES.md — `@eslint-sh/eslint-plugin`, shared configs
 */
import { Linter } from 'eslint';
import { defineConfig } from 'eslint/config';
import { describe, expect, it } from 'vitest';
import sh from '../src/index.js';

/**
 * Valid bash; a JavaScript parser rejects it. The issue's one-line fixture,
 * behind the shebang and strict-mode prologue the preset's rules require.
 */
const bashFixture =
  '#!/usr/bin/env bash\nset -euo pipefail\nif [[ "$1" == "foo" ]]; then echo matched; fi\n';

function lint(config: Parameters<typeof defineConfig>[0], filename: string) {
  return new Linter().verify(bashFixture, defineConfig(config), { filename });
}

/**
 * Reports once from the `File` visitor. `File` is the `ShellLanguage` root
 * node type (JavaScript's root is `Program`), so this message appearing
 * means the file was parsed and traversed as shell.
 */
const shellRootProbe = {
  rules: {
    'shell-root': {
      create(context: { report: (descriptor: { node: unknown; message: string }) => void }) {
        return {
          File(node: unknown) {
            context.report({ node, message: 'linted as shell' });
          },
        };
      },
    },
  },
};

describe('sh.configs.recommended — the object (criterion 1)', () => {
  const recommended = sh.configs.recommended;

  it('is a single config object, not an array', () => {
    expect(Array.isArray(recommended)).toBe(false);
    expect(typeof recommended).toBe('object');
  });

  it('has exactly the keys name, plugins, language, rules', () => {
    expect(Object.keys(recommended).sort()).toEqual(['language', 'name', 'plugins', 'rules']);
  });

  it('carries no files, ignores or languageOptions', () => {
    expect(recommended).not.toHaveProperty('files');
    expect(recommended).not.toHaveProperty('ignores');
    expect(recommended).not.toHaveProperty('languageOptions');
  });

  // Which rules it enables is covered by configs-membership.test.ts.
  it("is named 'sh/recommended' and selects language 'sh/sh'", () => {
    expect(recommended.name).toBe('sh/recommended');
    expect(recommended.language).toBe('sh/sh');
  });

  it('registers this plugin object, and only it, under the key sh', () => {
    expect(Object.keys(recommended.plugins ?? {})).toEqual(['sh']);
    expect(recommended.plugins?.sh).toBe(sh);
  });
});

describe('sh.configs.recommended — no language key needed (criterion 2)', () => {
  it('lints a .sh fixture with zero messages when extended under user files', () => {
    const userConfig = { files: ['**/*.sh'], extends: [sh.configs.recommended] };
    expect(userConfig).not.toHaveProperty('language');

    expect(lint(userConfig, 'test.sh')).toEqual([]);
  });

  it('control: without the preset and without language, the same file parses as JavaScript and fails', () => {
    const messages = lint({ files: ['**/*.sh'], plugins: { sh } }, 'test.sh');

    expect(messages).toHaveLength(1);
    expect(messages[0]?.fatal).toBe(true);
    expect(messages[0]?.message).toMatch(/^Parsing error/);
  });
});

describe('sh.configs.recommended — inherits the user files globs (criterion 3)', () => {
  it("lints the extensionless scripts/deploy through ShellLanguage with files: ['scripts/?*']", () => {
    const messages = lint(
      {
        files: ['scripts/?*'],
        plugins: { probe: shellRootProbe },
        rules: { 'probe/shell-root': 'error' },
        extends: [sh.configs.recommended],
      },
      'scripts/deploy',
    );

    // Exactly the probe's report: no parse error, and the root was `File`.
    expect(messages.map((m) => m.message)).toEqual(['linted as shell']);
    expect(messages[0]?.ruleId).toBe('probe/shell-root');
  });

  it("lints x.bash through ShellLanguage with files: ['**/*.bash']", () => {
    const messages = lint(
      {
        files: ['**/*.bash'],
        plugins: { probe: shellRootProbe },
        rules: { 'probe/shell-root': 'error' },
        extends: [sh.configs.recommended],
      },
      'x.bash',
    );

    expect(messages.map((m) => m.message)).toEqual(['linted as shell']);
  });

  it("lints scripts/deploy with zero messages when the preset is the entry's only content", () => {
    expect(
      lint({ files: ['scripts/?*'], extends: [sh.configs.recommended] }, 'scripts/deploy'),
    ).toEqual([]);
  });
});

describe('sh.configs.recommended — spread form (criterion 4)', () => {
  it('{ ...sh.configs.recommended, files } lints the .sh fixture with zero messages', () => {
    expect(lint({ ...sh.configs.recommended, files: ['**/*.sh'] }, 'test.sh')).toEqual([]);
  });

  it('spread form still parses as shell (probe sees the File root)', () => {
    const messages = lint(
      [
        { ...sh.configs.recommended, files: ['**/*.sh'] },
        {
          files: ['**/*.sh'],
          plugins: { probe: shellRootProbe },
          rules: { 'probe/shell-root': 'error' },
        },
      ],
      'test.sh',
    );

    expect(messages.map((m) => m.message)).toEqual(['linted as shell']);
  });
});

describe('sh.configs.recommended — user alias coexists (criterion 5)', () => {
  it('{ plugins: { shell: sh }, extends: [recommended] } lints without error', () => {
    const messages = lint(
      { files: ['**/*.sh'], plugins: { shell: sh }, extends: [sh.configs.recommended] },
      'test.sh',
    );

    expect(messages).toEqual([]);
  });
});

describe('sh.configs.recommended — self-reference (criterion 6)', () => {
  it('registering { plugins: { sh } } alongside the preset raises no "Cannot redefine plugin"', () => {
    const config = { files: ['**/*.sh'], plugins: { sh }, extends: [sh.configs.recommended] };

    expect(() => lint(config, 'test.sh')).not.toThrow();
    expect(lint(config, 'test.sh')).toEqual([]);
  });

  it('negative: a different object under the same sh key is rejected by ESLint', () => {
    // Proves the criterion 6 test is meaningful: ESLint does reject a
    // conflicting registration, and the preset avoids it only because
    // `plugins.sh` is the default export itself.
    const impostor = { ...sh };
    const config = {
      files: ['**/*.sh'],
      plugins: { sh: impostor },
      extends: [sh.configs.recommended],
    };

    expect(() => lint(config, 'test.sh')).toThrow(/Cannot redefine plugin "sh"/);
  });
});
