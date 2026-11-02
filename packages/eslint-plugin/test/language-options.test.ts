/**
 * Criterion 4 of https://github.com/mike-north/eslint-sh/issues/20:
 * `validateLanguageOptions` rejects an invalid dialect with a helpful
 * message; accepts all five dialects plus `shellVersion`;
 * `normalizeLanguageOptions(...).toJSON()` is stable for ESLint's config
 * caching regardless of the input object's key order.
 *
 * Also covers `directivePrefix` validation/normalization for
 * https://github.com/mike-north/eslint-sh/issues/22 — the language-option
 * half of criterion 5 (a configured non-default directive prefix); the
 * end-to-end half (a custom prefix actually suppressing through a real
 * `Linter.verify()`) lives in `directives.test.ts`.
 *
 * Also covers `shellVersion` shape validation for
 * https://github.com/mike-north/eslint-sh/issues/34 — `shellVersion` no
 * longer silently accepts garbage; see the "issue #34" describe block below.
 *
 * @see design/PACKAGES.md — `languageOptions` schema (`dialect`,
 *   `shellVersion`)
 * @see design/ARCHITECTURE.md — "SourceCode and Language objects" (directive
 *   prefix configurability)
 * @see https://eslint.org/docs/latest/extend/languages —
 *   "normalizeLanguageOptions(languageOptions) ... helpful ... to add
 *   custom serialization with a toJSON() method"
 */
import { describe, expect, it } from 'vitest';
import type { ShellDialect } from '../src/index.js';
import {
  normalizeShellLanguageOptions,
  validateShellLanguageOptions,
} from '../src/language/shell-language-options.js';
import { ShellLanguage } from '../src/language/shell-language.js';

const ALL_DIALECTS: readonly ShellDialect[] = ['bash', 'posix', 'mksh', 'bats', 'zsh'];

describe('validateShellLanguageOptions', () => {
  it.each(ALL_DIALECTS)('accepts the "%s" dialect', (dialect) => {
    expect(() => {
      validateShellLanguageOptions({ dialect });
    }).not.toThrow();
  });

  it('accepts a shellVersion string alongside a dialect', () => {
    expect(() => {
      validateShellLanguageOptions({ dialect: 'bash', shellVersion: '3.2' });
    }).not.toThrow();
  });

  it('accepts an empty options object — both fields are optional', () => {
    expect(() => {
      validateShellLanguageOptions({});
    }).not.toThrow();
  });

  it('silently ignores unknown keys, per the ESLint Language contract', () => {
    expect(() => {
      validateShellLanguageOptions({ someDownstreamOption: true });
    }).not.toThrow();
  });

  it('negative: rejects an invalid dialect with a helpful, actionable message', () => {
    expect.assertions(1 + ALL_DIALECTS.length);
    try {
      validateShellLanguageOptions({ dialect: 'fish' });
    } catch (error) {
      const message = (error as Error).message;
      // "Helpful" means: names the bad value, and lists what IS supported.
      expect(message).toContain('fish');
      for (const dialect of ALL_DIALECTS) {
        expect(message).toContain(dialect);
      }
    }
  });

  it('negative: rejects a non-string shellVersion', () => {
    expect(() => {
      validateShellLanguageOptions({ shellVersion: 3.2 });
    }).toThrow(/shellVersion/);
  });

  /**
   * https://github.com/mike-north/eslint-sh/issues/34: `shellVersion`
   * accepted any string — `'99.99'`, `'not-a-version'`, `''` — with exit 0
   * and zero feedback. These cases pin the fix: shape-valid values (MAJOR or
   * MAJOR.MINOR, numeric) continue to normalize exactly as before, and each
   * example from the study is validated per the acceptance criteria (a
   * shape-valid but nonexistent version like `'99.99'` remains accepted —
   * the check is shape, not a known-versions list).
   */
  describe('issue #34: shellVersion shape validation', () => {
    it.each(['3.2', '5', '10.14', '0', '0.0'])(
      'accepts shape-valid shellVersion %j',
      (shellVersion) => {
        expect(() => {
          validateShellLanguageOptions({ shellVersion });
        }).not.toThrow();
      },
    );

    it('accepts "99.99" — shape-valid though not a real known version', () => {
      expect(() => {
        validateShellLanguageOptions({ shellVersion: '99.99' });
      }).not.toThrow();
    });

    it('negative: rejects "not-a-version" with a message naming the option, value, and accepted shape', () => {
      expect.assertions(4);
      try {
        validateShellLanguageOptions({ shellVersion: 'not-a-version' });
      } catch (error) {
        const message = (error as Error).message;
        expect(message).toContain('shellVersion');
        expect(message).toContain('not-a-version');
        expect(message).toMatch(/MAJOR/);
        expect(error).toBeInstanceOf(TypeError);
      }
    });

    it('negative: rejects an empty-string shellVersion', () => {
      expect(() => {
        validateShellLanguageOptions({ shellVersion: '' });
      }).toThrow(/shellVersion/);
    });

    it.each(['3.', '.2', '3.2.1', 'v3.2', '3.2-rc1', ' 3.2', '3.2 '])(
      'negative: rejects malformed shellVersion shape %j',
      (shellVersion) => {
        expect(() => {
          validateShellLanguageOptions({ shellVersion });
        }).toThrow(TypeError);
      },
    );

    it('negative: rejects a non-string shellVersion (null)', () => {
      expect(() => {
        validateShellLanguageOptions({ shellVersion: null });
      }).toThrow(/shellVersion/);
    });
  });

  it('negative: rejects a dialect that is a number rather than a string', () => {
    expect(() => {
      validateShellLanguageOptions({ dialect: 5 });
    }).toThrow(/dialect/);
  });

  it('accepts a lowercase, hyphenated directivePrefix', () => {
    expect(() => {
      validateShellLanguageOptions({ directivePrefix: 'shellint-sh' });
    }).not.toThrow();
  });

  it('negative: rejects a directivePrefix containing uppercase characters', () => {
    expect(() => {
      validateShellLanguageOptions({ directivePrefix: 'ESLint' });
    }).toThrow(/directivePrefix/);
  });

  it('negative: rejects an empty-string directivePrefix', () => {
    expect(() => {
      validateShellLanguageOptions({ directivePrefix: '' });
    }).toThrow(/directivePrefix/);
  });

  it('negative: rejects a non-string directivePrefix', () => {
    expect(() => {
      validateShellLanguageOptions({ directivePrefix: 42 });
    }).toThrow(/directivePrefix/);
  });
});

describe('normalizeShellLanguageOptions', () => {
  it('defaults dialect to "bash" when unset', () => {
    expect(normalizeShellLanguageOptions({}).dialect).toBe('bash');
  });

  it('preserves an explicit dialect and shellVersion', () => {
    const normalized = normalizeShellLanguageOptions({ dialect: 'posix', shellVersion: '5.2' });
    expect(normalized.dialect).toBe('posix');
    expect(normalized.shellVersion).toBe('5.2');
  });

  it("toJSON() output has a fixed key order regardless of the input object's own key order (cache-key stability)", () => {
    const optionsInOneOrder = normalizeShellLanguageOptions({
      dialect: 'bash',
      shellVersion: '3.2',
    });
    const optionsInAnotherOrder = normalizeShellLanguageOptions({
      shellVersion: '3.2',
      dialect: 'bash',
    });

    // JSON.stringify calls .toJSON() automatically when present — this is
    // exactly the mechanism ESLint's config-caching machinery relies on.
    expect(JSON.stringify(optionsInOneOrder)).toBe(JSON.stringify(optionsInAnotherOrder));
    expect(JSON.stringify(optionsInOneOrder)).toBe(
      '{"dialect":"bash","directivePrefix":"eslint","shellVersion":"3.2"}',
    );
  });

  it('toJSON() omits shellVersion entirely when it was never set (not present as `undefined`), but always includes directivePrefix', () => {
    const normalized = normalizeShellLanguageOptions({});
    expect(JSON.stringify(normalized)).toBe('{"dialect":"bash","directivePrefix":"eslint"}');
    expect(Object.keys(normalized.toJSON())).toEqual(['dialect', 'directivePrefix']);
  });

  it('defaults directivePrefix to "eslint" when unset', () => {
    expect(normalizeShellLanguageOptions({}).directivePrefix).toBe('eslint');
  });

  it('preserves an explicit directivePrefix', () => {
    expect(normalizeShellLanguageOptions({ directivePrefix: 'shellint' }).directivePrefix).toBe(
      'shellint',
    );
  });
});

describe('ShellLanguage delegates to the shared validate/normalize functions', () => {
  const language = new ShellLanguage();

  it.each(ALL_DIALECTS)(
    'validateLanguageOptions accepts "%s" via the Language object',
    (dialect) => {
      expect(() => {
        language.validateLanguageOptions({ dialect });
      }).not.toThrow();
    },
  );

  it('negative: validateLanguageOptions rejects an invalid dialect via the Language object', () => {
    expect(() => {
      language.validateLanguageOptions({ dialect: 'fish' as ShellDialect });
    }).toThrow(TypeError);
  });

  it('normalizeLanguageOptions returns a stable, defaulted result via the Language object', () => {
    const normalized = language.normalizeLanguageOptions({});
    expect(normalized.dialect).toBe('bash');
    expect(JSON.stringify(normalized)).toBe('{"dialect":"bash","directivePrefix":"eslint"}');
  });
});
