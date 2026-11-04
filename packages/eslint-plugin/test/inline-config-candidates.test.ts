/**
 * Which comments `ShellSourceCode` treats as directive or inline-config
 * candidates, and how `applyInlineConfig` reads them:
 *
 * - `getInlineConfigNodes()` returns only comments whose text starts with the
 *   directive prefix followed by one of the four directive suffixes or by
 *   nothing, then whitespace or end of text. Ordinary comments, and words that
 *   merely start with the prefix (`eslintrc`), are not candidates.
 * - `applyInlineConfig()` reads only bare `<prefix> <rule-config>` comments.
 *   Disable/enable directives are not rule configuration. A rule configuration
 *   that does not parse becomes a file problem with `ruleId: null` at the
 *   comment's location, and contributes no configuration.
 * - A `directivePrefix` passed straight to the constructor is matched
 *   literally, even when it contains a regular-expression metacharacter, and a
 *   label the directive parser cannot read yields no directive rather than an
 *   error.
 *
 * Locations are one-based (`ShellLanguage` sets `lineStart` and `columnStart`
 * to 1) with an exclusive end column, counted by hand from each fixture.
 *
 * @see ../src/language/shell-source-code.ts — `getInlineConfigNodes`,
 *   `getDisableDirectives`, `applyInlineConfig`
 * @see ./directives.test.ts — directive forms and suppression end to end
 * @see https://eslint.org/docs/latest/extend/languages — "getInlineConfigNodes",
 *   "applyInlineConfig"
 * @see https://eslint.org/docs/latest/use/configure/rules#using-configuration-comments
 */
import { parseWithPositionsSync } from 'sh-ast';
import { describe, expect, it } from 'vitest';
import { ShellSourceCode } from '../src/language/shell-source-code.js';
import { adaptSyntaxFile } from '../src/language/syntax-view.js';

/**
 * Builds a `ShellSourceCode` for `source` from sh-ast's real parse with
 * comments kept, optionally with a `directivePrefix` given directly to the
 * constructor (bypassing the language's option validation).
 */
function sourceCodeFor(source: string, directivePrefix?: string): ShellSourceCode {
  const parsed = parseWithPositionsSync(source, { KeepComments: true });
  return new ShellSourceCode({
    text: source,
    ast: adaptSyntaxFile(parsed.File, source, parsed.Positions),
    ...(directivePrefix === undefined ? {} : { directivePrefix }),
  });
}

describe('getInlineConfigNodes', () => {
  it('returns only directive and inline-config comments, not ordinary comments', () => {
    const source = [
      '# just a note',
      '# eslintrc is configured elsewhere',
      '# eslint-disable-next-line probe/noop',
      'echo hi # eslint probe/noop: "warn"',
      '',
    ].join('\n');

    expect(
      sourceCodeFor(source)
        .getInlineConfigNodes()
        .map((comment) => comment.text),
    ).toEqual([' eslint-disable-next-line probe/noop', ' eslint probe/noop: "warn"']);
  });

  it('matches a constructor-supplied prefix containing "." literally and reads no directive from it', () => {
    const source = '# e.lint-disable probe/noop\n# exlint-disable probe/noop\necho hi\n';
    const sourceCode = sourceCodeFor(source, 'e.lint');

    expect(sourceCode.getInlineConfigNodes().map((comment) => comment.text)).toEqual([
      ' e.lint-disable probe/noop',
    ]);
    // `e.lint-disable` is not a label ESLint's directive parser recognizes
    // (labels are lowercase letters joined by `-`), so nothing is produced.
    expect(sourceCode.getDisableDirectives()).toEqual({ directives: [], problems: [] });
    expect(sourceCode.applyInlineConfig()).toEqual({ configs: [], problems: [] });
  });
});

describe('getDisableDirectives', () => {
  it('produces no directive for a bare inline rule configuration comment', () => {
    const source = '# eslint probe/noop: "warn"\necho hi\n';

    expect(sourceCodeFor(source).getDisableDirectives()).toEqual({ directives: [], problems: [] });
  });
});

describe('applyInlineConfig', () => {
  it('ignores disable and enable directives, which are not rule configuration', () => {
    const source = [
      '# eslint-disable probe/noop',
      '# eslint-disable-next-line probe/noop',
      'echo hi # eslint-disable-line probe/noop',
      '# eslint-enable probe/noop',
      '',
    ].join('\n');

    expect(sourceCodeFor(source).applyInlineConfig()).toEqual({ configs: [], problems: [] });
  });

  it('returns a parsed rule configuration with the comment location', () => {
    // `# eslint probe/noop: "warn"` is 27 code units on line 2.
    const source = 'echo hi\n# eslint probe/noop: "warn"\n';

    expect(sourceCodeFor(source).applyInlineConfig()).toEqual({
      configs: [
        {
          config: { rules: { 'probe/noop': 'warn' } },
          loc: { start: { line: 2, column: 1 }, end: { line: 2, column: 28 } },
        },
      ],
      problems: [],
    });
  });

  it('reports a rule configuration that does not parse as a problem, not as a config', () => {
    // `# eslint probe/noop: [` is 22 code units on line 2; the unclosed `[`
    // is not valid JSON-like configuration.
    const source = 'echo hi\n# eslint probe/noop: [\n';

    const { configs, problems } = sourceCodeFor(source).applyInlineConfig();

    expect(configs).toEqual([]);
    expect(problems.map(({ ruleId, loc }) => ({ ruleId, loc }))).toEqual([
      { ruleId: null, loc: { start: { line: 2, column: 1 }, end: { line: 2, column: 23 } } },
    ]);
    // The wording is the configuration parser's own; only its presence is pinned.
    expect(problems[0]?.message).toMatch(/\S/u);
  });
});
