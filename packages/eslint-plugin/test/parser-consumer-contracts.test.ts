/**
 * Parser upgrades must preserve the syntax that custom rules consume, including
 * opaque Zsh patterns, and keep here-document data intact when printing fixes.
 * Opaque pattern text is not interpreted through an invented recursive grammar.
 */
import { describe, expect, it } from 'vitest';
import { enumerateCommands } from 'sh-analysis';
import { LangZsh, parseSync, parseWithPositionsSync, printSync, walk } from 'sh-ast';
import { verifyShell } from './helpers.js';

describe('reverse-subscript patterns retain the selected Go representation', () => {
  it.each([
    'echo ${a[(r)$(eval foo)]}\n',
    'echo "${a[(r)$(eval foo)]}"\n',
    'echo é "${a[(r)$(eval foo)]}"\n',
  ])('retains raw patterns and uncertainty without inventing nested commands for %j', (source) => {
    const file = parseSync(source, { Variant: LangZsh });
    const substitutions: string[] = [];
    walk(file, (node) => {
      if (node?.Type === 'CmdSubst') {
        substitutions.push(printSync(node));
      }
      return true;
    });
    expect(substitutions).toEqual([]);
    const inventory = enumerateCommands(file, { dialect: 'zsh' });
    expect(inventory.commands.map((site) => site.argv0)).toEqual([{ static: true, text: 'echo' }]);
    expect(inventory.uncertainties).toMatchObject([{ reason: 'opaque-zsh-subscript' }]);
    expect(
      verifyShell(source, {
        languageOptions: { dialect: 'zsh' },
        rules: { 'sh/no-eval': 'error' },
      }),
    ).toEqual([]);
    expect(
      verifyShell(source, {
        languageOptions: { dialect: 'zsh' },
        rules: { 'sh/no-dynamic-invocation': 'error' },
      }),
    ).toMatchObject([{ messageId: 'opaqueExecutable', line: 1 }]);
    expect(printSync(file)).toBe(source);
    expect(printSync(file, { KeepPadding: true })).toBe(source);
  });

  it.each(['foo*', "don't*", "$'foo"])(
    'accepts the faithful raw pattern %s without assigning it a second shell grammar',
    (pattern) => {
      const source = `echo "\${a[(r)${pattern}]}"\n`;
      const file = parseSync(source, { Variant: LangZsh });
      expect(enumerateCommands(file, { dialect: 'zsh' }).uncertainties).toHaveLength(1);
      expect(printSync(file)).toBe(source);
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

it('preserves repeated flagged-pattern text without treating it as recursive arithmetic syntax', () => {
  const source = `echo \${a[${'(r)'.repeat(200)}foo]}\n`;
  for (const RecoverErrors of [0, 100_000]) {
    const file = parseSync(source, { Variant: LangZsh, RecoverErrors });
    const snapshot = parseWithPositionsSync(source, { Variant: LangZsh, RecoverErrors });
    expect(enumerateCommands(file, { dialect: 'zsh' }).uncertainties).toHaveLength(1);
    expect(enumerateCommands(snapshot.File, { dialect: 'zsh' }).uncertainties).toHaveLength(1);
    expect(printSync(file)).toBe(source);
  }
  expect(parseSync('echo ok\n').Type).toBe('File');
});
