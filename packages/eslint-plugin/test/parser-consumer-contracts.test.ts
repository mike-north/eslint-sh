/**
 * Parser upgrades must preserve the syntax that custom rules consume, including
 * nested Zsh commands, and keep here-document data intact when printing fixes.
 * Native resource refusals must leave the public parser usable for later files.
 */
import { describe, expect, it } from 'vitest';
import { enumerateCommands } from '../src/syntax/analyze.js';
import {
  LangZsh,
  parseSync,
  parseWithPositionsSync,
  printSync,
  ShParseMaxDepthError,
  walk,
} from '../src/syntax/index.js';
import { verifyShell } from './helpers.js';

describe('reverse-subscript commands remain visible to consumers', () => {
  it.each([
    'echo ${a[(r)$(eval foo)]}\n',
    'echo "${a[(r)$(eval foo)]}"\n',
    'echo é "${a[(r)$(eval foo)]}"\n',
  ])('retains traversal, command context, linting and printing for %j', (source) => {
    const file = parseSync(source, { Variant: LangZsh });
    const substitutions: string[] = [];
    walk(file, (node) => {
      if (node?.Type === 'CmdSubst') {
        substitutions.push(printSync(node));
      }
      return true;
    });
    expect(substitutions).toEqual(['$(eval foo)']);
    expect(enumerateCommands(file).map((site) => [site.argv0, site.context])).toEqual([
      [{ static: true, text: 'echo' }, []],
      [{ static: true, text: 'eval' }, [{ kind: 'cmdSubst' }]],
    ]);
    expect(
      verifyShell(source, {
        languageOptions: { dialect: 'zsh' },
        rules: { 'sh/no-eval': 'error' },
      }),
    ).toMatchObject([{ ruleId: 'sh/no-eval', messageId: 'noEval', line: 1 }]);
    expect(printSync(file)).toBe(source);
    expect(printSync(file, { KeepPadding: true })).toBe(source);
  });

  it.each(['foo*', "don't*", "$'foo"])(
    'retains a loud refusal for the unsupported baseline form %s',
    (pattern) => {
      expect(() => parseSync(`echo "\${a[(r)${pattern}]}"\n`, { Variant: LangZsh })).toThrow();
    },
  );
});

it('preserves internal tabs in a tab-stripped here-document under both printers', () => {
  const file = parseSync('cat <<-EOF\n\tone\ttwo\n\tEOF\n');
  // Only line-leading tabs are indentation; the tab separating words is data.
  const expected = 'cat <<-EOF\n\tone\ttwo\nEOF\n';
  expect(printSync(file)).toBe(expected);
  expect(printSync(file, { KeepPadding: true })).toBe(expected);
});

it('keeps continuation tabs as data when an expanded here-document is indented', () => {
  const source =
    'value=x\nf() {\n\tcat <<-EOF\n\talpha\\\n\t\tbeta\\\n\tgamma $value\n\tEOF\n}\nf\n';
  const file = parseSync(source);
  // Continuation lines join before <<- strips indentation. Adding an indent on
  // those physical lines would add literal tabs to the command's input data.
  const expected =
    'value=x\nf() {\n\tcat <<-EOF\n\t\talpha\\\n\t\tbeta\\\n\tgamma $value\n\tEOF\n}\nf\n';
  expect(printSync(file)).toBe(expected);
  expect(printSync(file, { KeepPadding: true })).toBe(expected);
});

it('recognizes escaped quotes inside a quoted backtick substitution', () => {
  const source = 'printf "%s\\n" "`printf "%s" \\"${value}\\"`"\n';
  // These escaped quotes belong to the nested command. Its expansion is a
  // single quoted argument, so a quote suggestion would be a false positive.
  expect(verifyShell(source, { rules: { 'sh/quote-expansions': 'error' } })).toEqual([]);
  const expected = 'printf "%s\\n" "$(printf "%s" "${value}")"\n';
  const file = parseSync(source);
  expect(printSync(file)).toBe(expected);
  // KeepPadding retains the closing delimiter's source column after unescaping.
  expect(printSync(file, { KeepPadding: true })).toBe(
    'printf "%s\\n" "$(printf "%s" "${value}" )"\n',
  );
});

it.each([parseSync, parseWithPositionsSync])(
  'refuses bounded reverse-subscript recursion and then parses an ordinary file',
  (parse) => {
    // This finite parse-only fixture exercises the restored recursive flag edge.
    const source = `echo \${a[${'(r)'.repeat(200)}foo]}\n`;
    for (const RecoverErrors of [0, 100_000]) {
      expect(() => parse(source, { Variant: LangZsh, RecoverErrors })).toThrow(
        ShParseMaxDepthError,
      );
      expect(() => parse('echo alive\n', { Variant: LangZsh, RecoverErrors })).not.toThrow();
    }
  },
);
