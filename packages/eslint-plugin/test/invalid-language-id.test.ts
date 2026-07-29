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
import { describe, expect, it } from 'vitest';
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
});
