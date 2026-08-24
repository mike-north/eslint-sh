/**
 * Regression/evidence test for
 * https://github.com/mike-north/eslint-sh/issues/64, criterion (1): "The
 * invalid-language-id error enumerates available language keys in the
 * plugin's namespace, OR an upstream issue is filed and linked if ESLint
 * core owns the message."
 *
 * A typo'd `language` value (e.g. `language: 'sh/nope'` instead of the
 * registered `'sh/sh'`) throws before any of this plugin's own code ever
 * runs: `eslint`'s `Config` constructor (`lib/config/config.js`) validates
 * `language` against `plugins[pluginName].languages` and throws
 * synchronously, entirely inside ESLint core — verified below against a
 * real `eslint` 10 `Linter.verify()` call using this package's real plugin
 * object (not a hand-built approximation of the config-validation
 * pipeline). Since this plugin never gets a chance to intercept or enrich
 * that message, criterion (1) took the "or an upstream issue is filed and
 * linked" branch: https://github.com/eslint/eslint/issues/21171.
 *
 * @see ../../eslint-sh/README.md — the Troubleshooting entry for this exact
 *   error, which cites the same upstream issue
 * @see https://github.com/eslint/eslint/issues/21171 — the upstream issue
 */
import { Linter } from 'eslint';
import { describe, expect, it, vi } from 'vitest';
import shPlugin from '../src/index.js';

describe('criterion 1: an invalid `language` id throws from ESLint core, before plugin code runs', () => {
  it('throws "Could not find ... in plugin ..." with no enumeration of the plugin\'s registered languages', () => {
    const linter = new Linter();

    let caught: unknown;
    try {
      linter.verify(
        'echo hi\n',
        { files: ['**/*.sh'], plugins: { sh: shPlugin }, language: 'sh/nope' },
        { filename: 'a.sh' },
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(TypeError);
    expect((caught as Error).message).toBe('Key "language": Could not find "nope" in plugin "sh".');
    // The specific gap this criterion documents: the message never lists
    // this plugin's one actually-registered language id ("sh").
    expect((caught as Error).message).not.toContain('sh/sh');
  });

  it("never invokes any of this plugin's language hooks — the error string alone cannot prove non-invocation", () => {
    // A message assertion only proves what ESLint core *said*; it says
    // nothing about whether any of this plugin's own language-hook code
    // actually ran before the throw. Instrument every hook `Config`'s
    // validation could plausibly reach and assert zero calls, so a future
    // ESLint core change that starts probing the language object before
    // validating its id would fail this test rather than pass silently.
    const language = shPlugin.languages.sh;
    const validateLanguageOptions = vi.spyOn(language, 'validateLanguageOptions');
    const normalizeLanguageOptions = vi.spyOn(language, 'normalizeLanguageOptions');
    const parse = vi.spyOn(language, 'parse');
    const createSourceCode = vi.spyOn(language, 'createSourceCode');

    const linter = new Linter();

    let caught: unknown;
    try {
      linter.verify(
        'echo hi\n',
        { files: ['**/*.sh'], plugins: { sh: shPlugin }, language: 'sh/nope' },
        { filename: 'a.sh' },
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(TypeError);
    expect(validateLanguageOptions).not.toHaveBeenCalled();
    expect(normalizeLanguageOptions).not.toHaveBeenCalled();
    expect(parse).not.toHaveBeenCalled();
    expect(createSourceCode).not.toHaveBeenCalled();

    validateLanguageOptions.mockRestore();
    normalizeLanguageOptions.mockRestore();
    parse.mockRestore();
    createSourceCode.mockRestore();
  });
});
