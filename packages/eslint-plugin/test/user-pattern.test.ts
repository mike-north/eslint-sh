/**
 * Unit tests for the shared guard on user-supplied regex options
 * (https://github.com/mike-north/eslint-sh/issues/221, criterion 2). Every
 * expected value is written by hand from the source under test.
 *
 * @see ../src/rules/user-pattern.ts
 */
import { describe, expect, it } from 'vitest';
import { compileUserPattern, findNestedRepetition } from '../src/rules/user-pattern.js';

describe('findNestedRepetition accepts patterns with at most one level of repetition', () => {
  const accepted: readonly string[] = [
    // The three rules' defaults.
    '^(?!.*-(?:stdin|file)$)--?(?:access-|auth-?)?(?:password|passwd|token|secret|api-?key|auth(?:key|orization)?)(?![a-z])',
    '(_TOKEN|_SECRET|_PASSWORD|_KEY)$',
    '^[A-Z][A-Z0-9_]*$',
    // Patterns the existing rule tests and docs use.
    '_PAT$',
    '^g_',
    '(_TOKEN|_SECRET|_PASSWORD|_KEY|_PAT)$',
    // The safe rewrite the docs recommend.
    '^[A-Z0-9_]*_KEY$',
    // A repeated group with no repetition inside it.
    '^(?:-[a-z])+$',
    '(?:ab){2,}',
    // A group that repeats, made optional or repeated at most once.
    '(a+)?',
    '(?:a*){1}',
    '(?:a+){0,1}',
    // Quantifier characters that are literal or inside a class.
    '[(+*)]+',
    String.raw`\(a+\)*`,
    String.raw`(?:\*)+`,
    'a{,5}',
    String.raw`(?:\u{1F600})+`,
    String.raw`(?:\p{Lu})+`,
    String.raw`(?<n>a)(?:\k<n>)+`,
    // Several repetitions side by side, not nested.
    '^a*b*c+$',
  ];
  for (const source of accepted) {
    it(`accepts ${source}`, () => {
      expect(findNestedRepetition(source)).toBeUndefined();
    });
  }
});

describe('findNestedRepetition rejects a repetition of a group that already repeats', () => {
  const rejected: readonly (readonly [string, { outer: string; group: string }])[] = [
    ['^([A-Z]+_?)*_KEY$', { outer: '*', group: '([A-Z]+_?)' }],
    ['(a*)*', { outer: '*', group: '(a*)' }],
    ['(a+)+', { outer: '+', group: '(a+)' }],
    ['(?:a{2,})+', { outer: '+', group: '(?:a{2,})' }],
    ['(a{1,3})*', { outer: '*', group: '(a{1,3})' }],
    ['(a+){2}', { outer: '{2}', group: '(a+)' }],
    ['(a+)*?', { outer: '*?', group: '(a+)' }],
    ['(a|b+)*', { outer: '*', group: '(a|b+)' }],
    // The inner repetition is two groups deep.
    ['(?:x(?:y*))+', { outer: '+', group: '(?:x(?:y*))' }],
    ['((a)+)*', { outer: '*', group: '((a)+)' }],
    // A repeated class or escape inside the group counts the same as a letter.
    [String.raw`^(\w+\s?)*$`, { outer: '*', group: String.raw`(\w+\s?)` }],
  ];
  for (const [source, expected] of rejected) {
    it(`rejects ${source}`, () => {
      expect(findNestedRepetition(source)).toEqual(expected);
    });
  }
});

describe('compileUserPattern', () => {
  it('returns a RegExp compiled with the given flags for an accepted source', () => {
    const pattern = compileUserPattern('sh/x', 'patterns[0]', '^[A-Z0-9_]*_KEY$', 'i');
    expect(pattern.source).toBe('^[A-Z0-9_]*_KEY$');
    expect(pattern.flags).toBe('i');
    expect(pattern.test('api_key')).toBe(true);
  });

  it('names the rule, option and source when the source is not a valid expression', () => {
    expect(() => compileUserPattern('sh/prefer-local', 'allowPattern', '(unclosed', 'u')).toThrow(
      new TypeError(
        'sh/prefer-local: `allowPattern` must be a valid regular expression; got "(unclosed".',
      ),
    );
  });

  it('names the rule, option, group and quantifier when the source nests a repetition', () => {
    expect(() =>
      compileUserPattern('sh/no-secret-env-reads', 'patterns[1]', '^([A-Z]+_?)*_KEY$', ''),
    ).toThrow(
      new TypeError(
        'sh/no-secret-env-reads: `patterns[1]` ("^([A-Z]+_?)*_KEY$") repeats ([A-Z]+_?) with `*`, ' +
          'and that group already repeats. The pattern runs against names the linted script chooses, ' +
          'and a nested repetition can take exponential time on a long name. Rewrite it with one level ' +
          'of repetition, for example `[A-Z0-9_]*` instead of `([A-Z]+_?)*`.',
      ),
    );
  });

  it('checks syntax before nesting, so an invalid source gets the syntax message', () => {
    expect(() => compileUserPattern('sh/x', 'allowPattern', '(a+)*(', '')).toThrow(
      /must be a valid regular expression/u,
    );
  });
});

describe('documented limits of the guard', () => {
  // The docs say these slow forms pass the check, so the docs stay honest
  // only while the guard keeps accepting them. Accepting them is not a claim
  // that they are safe.
  const knownMisses: readonly string[] = [
    '^([A-Z]|[A-Z0-9])+_KEY$', // alternation branches overlap under a repetition
    '(a|a)+$',
    '^(A|AA)*$',
    '.*.*.*x', // adjacent quantifiers that can match the same text
  ];
  for (const source of knownMisses) {
    it(`still accepts ${source}, which the docs list as not caught`, () => {
      expect(findNestedRepetition(source)).toBeUndefined();
    });
  }

  it('rejects a linear pattern, and the documented rewrite accepts exactly the same names', () => {
    const rejected = /^(?:SECRET|TOKEN|PASSWORD)(?:_[A-Z]+)*$/u;
    const rewrite = '^(?:SECRET|TOKEN|PASSWORD)(?!.*_(?:_|$))(?:_[A-Z][A-Z_]*)?$';
    expect(findNestedRepetition(rejected.source)).toBeDefined();
    expect(findNestedRepetition(rewrite)).toBeUndefined();
    const compiled = compileUserPattern('sh/no-secret-env-reads', 'patterns[0]', rewrite, 'u');
    // Hand-written from the grammar: a word, then zero or more `_` + capital-letter runs.
    const names: readonly [string, boolean][] = [
      ['SECRET', true],
      ['TOKEN_ID', true],
      ['PASSWORD_AB_CD', true],
      ['SECRET_', false], // a segment needs at least one letter
      ['SECRET__A', false], // so does the gap between segments
      ['SECRETA', false], // segments start with `_`
      ['TOKEN_a', false], // capitals only
      ['SECRET_A_', false],
      ['KEY_A', false],
    ];
    for (const [name, expected] of names) {
      expect([name, compiled.test(name)]).toEqual([name, expected]);
      expect([name, rejected.test(name)]).toEqual([name, expected]);
    }
  });
});
