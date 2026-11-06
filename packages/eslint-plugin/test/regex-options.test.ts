/**
 * The regex-option contract from issue #250: Unicode syntax is shared, while
 * each rule retains its case behavior and reports configuration errors with
 * enough context to locate the offending source. These use real ESLint so
 * schema validation cannot silently preempt the shared compiler's errors.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileUserPattern } from '../src/rules/user-pattern.js';
import { verifyShell } from './helpers.js';

/** Every regex-accepting rule and the option location users need in an error. */
const regexRules = [
  {
    name: 'no-secret-flags',
    option: 'patterns[1]',
    options: (source: string) => ({ patterns: ['token', source] }),
  },
  {
    name: 'no-secret-env-reads',
    option: 'patterns[1]',
    options: (source: string) => ({ patterns: ['TOKEN', source] }),
  },
  {
    name: 'prefer-local',
    option: 'allowPattern',
    options: (source: string) => ({ allowPattern: source }),
  },
] as const;

describe('all regex options compile with Unicode semantics', () => {
  it('enforces u centrally even when callers supply no flags or only i', () => {
    expect(compileUserPattern('sh/x', 'pattern', '.', '').flags).toBe('u');
    expect(compileUserPattern('sh/x', 'pattern', '.', 'i').flags).toBe('iu');
    expect(compileUserPattern('sh/x', 'pattern', '.', 'u').flags).toBe('u');
  });

  for (const { name, option, options } of regexRules) {
    for (const source of ['(', String.raw`\-`, String.raw`\q`, String.raw`[\q]`, 'a{,5}']) {
      it(`${name} identifies ${option} and ${JSON.stringify(source)} in its config error`, () => {
        expect(() =>
          verifyShell('f(){ x=1; }\n', {
            rules: { [`sh/${name}`]: ['error', options(source)] },
          }),
        ).toThrow(
          `rules["sh/${name}"].${option}: must be a valid regular expression; received ${JSON.stringify(source)}.`,
        );
      });
    }

    it(`${name} accepts Unicode ranges that flagless schema regex validation rejects`, () => {
      // Braced code point escapes form a range only under Unicode semantics.
      const source = String.raw`^[\u{41}-\u{5A}]+$`;
      expect(() => new RegExp(source)).toThrow();
      expect(() =>
        verifyShell('echo ok\n', {
          rules: { [`sh/${name}`]: ['error', options(source)] },
        }),
      ).not.toThrow();
    });

    it(`${name} accepts an escaped hyphen inside a character class`, () => {
      expect(() =>
        verifyShell('echo ok\n', {
          rules: { [`sh/${name}`]: ['error', options(String.raw`[\-]`)] },
        }),
      ).not.toThrow();
    });

    it(`${name} compiles its default patterns`, () => {
      expect(() =>
        verifyShell('f(){ x=1; }\n', { rules: { [`sh/${name}`]: 'error' } }),
      ).not.toThrow();
    });
  }

  it('prefer-local validates regex configuration even when the dialect has no local declarations', () => {
    expect(() =>
      verifyShell('echo ok\n', {
        languageOptions: { dialect: 'posix' },
        rules: { 'sh/prefer-local': ['error', { allowPattern: String.raw`\q` }] },
      }),
    ).toThrow('rules["sh/prefer-local"].allowPattern: must be a valid regular expression');
  });

  it('the documented migration rewrites match literal text under u', () => {
    for (const [source, text] of [
      ['-', '-'],
      ['q', 'q'],
      [String.raw`a\{,5\}`, 'a{,5}'],
    ]) {
      expect(compileUserPattern('sh/x', 'pattern', source, 'u').test(text)).toBe(true);
    }
  });

  it('no-secret-flags treats an astral code point as one Unicode atom', () => {
    expect(
      verifyShell('cli --🔐=abc\n', {
        rules: { 'sh/no-secret-flags': ['error', { patterns: [String.raw`^--\u{1F510}$`] }] },
      }).map(({ messageId }) => messageId),
    ).toEqual(['secretFlag']);
  });
});

describe('rule-page matching examples are executable contracts', () => {
  for (const { name } of regexRules) {
    const page = readFileSync(new URL(`../docs/rules/${name}.md`, import.meta.url), 'utf8');
    // Each row contains JSON options, literal shell input, and a hand-written
    // finding count. No input is executed; only the ESLint language reads it.
    const rows = [...page.matchAll(/^\| `([^`]+)` \| `([^`]+)` \| (\d+) \|$/gmu)];
    it(`${name} documents its case behavior and links to the shared contract`, () => {
      expect(rows.length).toBeGreaterThanOrEqual(3);
      expect(page).toContain('./README.md#regular-expression-options');
    });
    for (const [, options, code, count] of rows) {
      it(`${name}: ${options} on ${code} yields ${count} findings`, () => {
        const messages = verifyShell(`${code}\n`, {
          rules: { [`sh/${name}`]: ['error', JSON.parse(options)] },
        });
        expect(
          messages.every(({ ruleId, fatal }) => ruleId === `sh/${name}` && fatal !== true),
        ).toBe(true);
        expect(messages).toHaveLength(Number(count));
      });
    }
  }
});
