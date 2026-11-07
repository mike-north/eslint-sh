/**
 * `ShellLanguage`'s defaults and boundary handling when it is driven directly
 * (without ESLint's `normalizeLanguageOptions` step first), and the exact
 * shape of what option validation and normalization return.
 *
 * - `parse` without a `dialect` parses as Bash, and never throws: an input
 *   failure that carries no syntax position (here, a source string with an
 *   unpaired surrogate, which has no exact UTF-8 bytes to parse) becomes one
 *   fatal message at 1:1.
 * - `createSourceCode` without `directivePrefix` / `dialect` falls back to
 *   `"eslint"` / `"bash"`, so `# eslint-disable` comments are recognized and
 *   `sourceCode.dialect` reads `"bash"`.
 * - `validateShellLanguageOptions` rejects a `directivePrefix` that is not a
 *   string, even one whose string form would be a valid label, and lists the
 *   supported dialects as a readable, comma-separated list.
 * - `normalizeShellLanguageOptions` omits `minBashVersion` entirely when the
 *   caller supplied none, rather than carrying an `undefined` key.
 *
 * @see ../src/language/shell-language.ts — TSDoc of `parse` and `createSourceCode`
 * @see ../src/language/shell-language-options.ts — TSDoc of the validator and normalizer
 * @see https://eslint.org/docs/latest/extend/languages#the-parse-method
 * @see https://infra.spec.whatwg.org/#surrogate
 */
import type { File } from '@eslint/core';
import { describe, expect, it } from 'vitest';
import { ShellLanguage } from '../src/language/shell-language.js';
import {
  normalizeShellLanguageOptions,
  validateShellLanguageOptions,
} from '../src/language/shell-language-options.js';
import { verifyShell } from './helpers.js';

/** A `File` record for `body` at `script.sh`, as ESLint hands it to the language. */
function fileOf(body: string): File {
  return { path: 'script.sh', physicalPath: 'script.sh', body, bom: false };
}

describe('ShellLanguage.parse', () => {
  it('parses as Bash when no dialect is configured (Bash arrays are accepted)', () => {
    const result = new ShellLanguage().parse(fileOf('a=(1 2)\n'), { languageOptions: {} });
    expect(result.ok).toBe(true);
  });

  it('reports a source with an unpaired surrogate as one fatal message at 1:1 instead of throwing', () => {
    const messages = verifyShell('echo x\ud800\n');
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ fatal: true, severity: 2, line: 1, column: 1 });
    expect(messages[0].message).toContain('surrogate');
  });
});

describe('ShellLanguage.createSourceCode without normalized options', () => {
  /** The `ShellSourceCode` for `code`, created with no `languageOptions` at all. */
  function sourceCodeFor(code: string) {
    const language = new ShellLanguage();
    const file = fileOf(code);
    const parsed = language.parse(file, { languageOptions: {} });
    if (!parsed.ok) throw new Error('fixture must parse');
    return language.createSourceCode(file, parsed, { languageOptions: {} });
  }

  it('reads the dialect as "bash"', () => {
    expect(sourceCodeFor('echo ok\n').dialect).toBe('bash');
  });

  it('recognizes `# eslint-disable-next-line` as a disable directive', () => {
    const { directives } = sourceCodeFor(
      '# eslint-disable-next-line sh/no-eval\neval x\n',
    ).getDisableDirectives();
    expect(directives.map(({ type, value }) => ({ type, value }))).toEqual([
      { type: 'disable-next-line', value: 'sh/no-eval' },
    ]);
  });
});

describe('validateShellLanguageOptions', () => {
  it('rejects a non-string directivePrefix whose string form would be a valid label', () => {
    expect(() => {
      validateShellLanguageOptions({ directivePrefix: ['eslint'] });
    }).toThrow(TypeError);
  });

  it('lists the supported dialects separated by ", "', () => {
    expect(() => {
      validateShellLanguageOptions({ dialect: 'fish' });
    }).toThrow('must be one of bash, posix, mksh, bats, zsh;');
  });
});

describe('normalizeShellLanguageOptions', () => {
  it('has no minBashVersion key at all when none was supplied', () => {
    expect(Object.hasOwn(normalizeShellLanguageOptions({}), 'minBashVersion')).toBe(false);
  });
});
