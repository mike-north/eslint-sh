/**
 * The standing quality gate "multibyte fixtures run against every fixer"
 * (design/MILESTONES.md, issue #199), enforced rather than remembered.
 *
 * `FIXTURES` holds, per rule, one or more scripts that carry non-ASCII text
 * (emoji, which is a UTF-16 surrogate pair, and CJK / accented letters) both
 * before and after the place the rule edits, together with the exact output
 * of each edit, written by hand from the fixture text. The gate tests then
 * enumerate every rule in the plugin's registry that declares `meta.fixable`
 * or `meta.hasSuggestions` and fail when:
 *
 *   - a fixer has no fixture (a new fixer cannot ship without one);
 *   - a fixture's edit does not have non-ASCII *code* on both sides of its
 *     range. Code means the words of the AST (`Word` node ranges), so
 *     non-ASCII that lives only in comments does not count: a comment says
 *     nothing about range arithmetic over code. An edit that begins at offset
 *     0 has nothing before it, so only the code after it is required; a
 *     fixer that can only ever edit a header (`noCodeBefore`) states why;
 *   - a fixer's output differs from the hand-written one;
 *   - a fixture names a rule that has no fixer, or an unknown rule.
 *
 * The registry is read from `src/rules/index.ts`, the same record the plugin
 * object ships, so the gate sees exactly the rules a consumer gets.
 */
import { Linter } from 'eslint';
import type { Linter as LinterNS } from 'eslint';
import { describe, expect, it } from 'vitest';
import shPlugin, { commentPragma } from '../src/index.js';
import { rules } from '../src/rules/index.js';

/** One multibyte fixture for a fixer. */
interface Fixture {
  /** The rule's registry name (`compat/no-mapfile`). */
  readonly rule: string;
  /** What the fixture shows, for failure messages. */
  readonly name: string;
  readonly code: string;
  readonly languageOptions?: Record<string, unknown>;
  readonly options?: readonly unknown[];
  readonly settings?: Record<string, unknown>;
  /**
   * Why no code can come before the edit, for a fixer whose site is only
   * ever at the very start of what it reads (a header). Waives the "code
   * before" requirement, and the gate checks that the fixture really has no
   * code before the edit. The "code after" requirement is never waived.
   */
  readonly noCodeBefore?: string;
  /** The script after the rule's autofix, for a rule that declares `fixable`. */
  readonly fix?: string;
  /** The script after each suggestion, in order, for a rule that declares `hasSuggestions`. */
  readonly suggestions?: readonly string[];
}

/*
 * Every expected string below is hand-derived from `code`: it is `code` with
 * the rule's documented edit applied, and nothing else changed.
 */
const FIXTURES: readonly Fixture[] = [
  {
    rule: 'require-shebang',
    name: 'inserts an env shebang line before emoji and CJK text',
    code: 'echo "🎉" 你好\n',
    fix: '#!/usr/bin/env bash\necho "🎉" 你好\n',
  },
  {
    rule: 'require-strict-mode',
    name: 'inserts the prologue ahead of a script whose code is multibyte',
    code: 'echo "你好 🎉"\n',
    fix: 'set -euo pipefail\necho "你好 🎉"\n',
  },
  {
    rule: 'prefer-local',
    name: 'inserts local before the first statement of a function, among emoji and CJK',
    code: 'echo "🎉 é"\nf() {\n  x="你好"\n}\necho "日本"\n',
    fix: 'echo "🎉 é"\nf() {\n  local x\n  x="你好"\n}\necho "日本"\n',
  },
  {
    rule: 'no-unused-declarations',
    name: 'removes one name from a header declaration ahead of multibyte code',
    code: '# uses: jq curl\necho "你好" | jq .\n',
    noCodeBefore: 'commentPragma reads only the header, which holds comments and blank lines',
    settings: { sh: { declarationConvention: commentPragma } },
    fix: '# uses: jq\necho "你好" | jq .\n',
  },
  {
    rule: 'no-unchecked-cd',
    name: 'appends || exit after a cd whose path is multibyte, before more multibyte text',
    code: 'echo 🎉; cd "/tmp/日本"; echo é\n',
    suggestions: ['echo 🎉; cd "/tmp/日本" || exit; echo é\n'],
  },
  {
    rule: 'no-masked-exit-status',
    name: 'splits a declaration whose value is multibyte, among emoji and CJK text',
    code: 'echo "🎉 é"\nf() {\n  local x="你好$(cmd)"\n}\necho "日本"\n',
    suggestions: ['echo "🎉 é"\nf() {\n  local x\n  x="你好$(cmd)"\n}\necho "日本"\n'],
  },
  {
    rule: 'compat/no-negative-array-index',
    name: 'rewrites a negative index among emoji and CJK text',
    code: 'echo "🎉 日本 é ${arr[-1]} 你好 🎉"\n',
    languageOptions: { dialect: 'bash', minBashVersion: '4.0' },
    suggestions: ['echo "🎉 日本 é ${arr[$((${#arr[@]}-1))]} 你好 🎉"\n'],
  },
  {
    rule: 'compat/no-mapfile',
    name: 'replaces mapfile with a read loop between multibyte commands',
    code: 'echo 🎉\nmapfile -t lines < "入力.txt"; echo é\n',
    languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
    suggestions: [
      'echo 🎉\n{ lines=(); while IFS= read -r || [ -n "$REPLY" ]; do lines+=("$REPLY"); done; } < "入力.txt"; echo é\n',
    ],
  },
  {
    rule: 'compat/no-source',
    name: 'replaces source with a dot between multibyte commands',
    code: 'echo 🎉; source "./日本.sh"; echo é\n',
    languageOptions: { dialect: 'posix' },
    suggestions: ['echo 🎉; . "./日本.sh"; echo é\n'],
  },
  {
    rule: 'compat/no-pipe-all',
    name: 'writes 2>&1 | in place of |& between emoji and CJK',
    code: 'echo "🎉 日本" |& grep "é"\n',
    languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
    suggestions: ['echo "🎉 日本" 2>&1 | grep "é"\n'],
  },
  {
    rule: 'compat/no-append-all-redirect',
    name: 'rewrites &>> into >> file 2>&1 with a multibyte target and text after it',
    code: 'echo "🎉" &>> "日本.log"; echo é\n',
    languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
    suggestions: ['echo "🎉" >> "日本.log" 2>&1; echo é\n'],
  },
  {
    rule: 'compat/no-nounset-empty-array',
    name: 'guards an array expansion among emoji and CJK',
    code: 'set -u\necho "🎉 日本" "${a[@]}" "é"\n',
    languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
    suggestions: ['set -u\necho "🎉 日本" ${a[@]+"${a[@]}"} "é"\n'],
  },
  {
    rule: 'require-tty-guard',
    name: 'wraps an interactive read in a tty guard, among emoji and CJK',
    code: 'echo "🎉"; read -p "名前: " name; echo "é"\n',
    suggestions: ['echo "🎉"; if [ -t 0 ]; then read -p "名前: " name; fi; echo "é"\n'],
  },
  {
    rule: 'quote-expansions',
    name: 'quotes an expansion between emoji and CJK',
    code: 'echo 🎉 $name 你好\n',
    suggestions: ['echo 🎉 "$name" 你好\n'],
  },
];

/** `text` with one ESLint edit (`{ range, text }`) applied. */
function applyEdit(
  text: string,
  edit: { readonly range: readonly [number, number]; readonly text: string },
): string {
  return text.slice(0, edit.range[0]) + edit.text + text.slice(edit.range[1]);
}

/**
 * The source ranges of `code`'s words, from the language's AST. Comments are
 * not words, so non-ASCII inside a range here is non-ASCII in code.
 */
function codeRanges(code: string, languageOptions?: Record<string, unknown>): [number, number][] {
  const found: [number, number][] = [];
  new Linter().verify(
    code,
    {
      files: ['**'],
      plugins: {
        sh: shPlugin,
        probe: {
          rules: {
            words: {
              create: () => ({
                Word(node: { range: [number, number] }) {
                  found.push([node.range[0], node.range[1]]);
                },
              }),
            },
          },
        },
      },
      language: 'sh/sh',
      ...(languageOptions ? { languageOptions } : {}),
      rules: { 'probe/words': 'error' },
    },
    { filename: 'fixture.sh' },
  );
  return found;
}

/** Whether a character outside ASCII lies in `[from, to)` and inside one of the word `ranges`. */
function hasNonAsciiCode(
  code: string,
  ranges: readonly [number, number][],
  from: number,
  to: number,
): boolean {
  for (let i = from; i < to; i++) {
    if (code.charCodeAt(i) < 0x80) continue;
    if (ranges.some(([start, end]) => start <= i && i < end)) return true;
  }
  return false;
}

/**
 * Why `fixture`'s edit `range` is not surrounded by multibyte code, or
 * `undefined` when it is. Non-ASCII in a comment does not count. An edit that
 * begins at offset 0 has nothing before it, so only the code after is required.
 */
function surroundingProblem(
  fixture: Pick<Fixture, 'code' | 'languageOptions' | 'noCodeBefore'>,
  range: readonly [number, number],
): string | undefined {
  const ranges = codeRanges(fixture.code, fixture.languageOptions);
  const [start, end] = range;
  if (fixture.noCodeBefore !== undefined) {
    if (ranges.some(([wordStart]) => wordStart < start)) {
      return 'the fixture waives code before the edit but has some';
    }
  } else if (start > 0 && !hasNonAsciiCode(fixture.code, ranges, 0, start)) {
    return 'no non-ASCII code before the edit';
  }
  if (!hasNonAsciiCode(fixture.code, ranges, end, fixture.code.length)) {
    return 'no non-ASCII code after the edit';
  }
  return undefined;
}

/** The registry names of the rules that declare an autofix, and those that declare suggestions. */
function fixers(): { readonly fixable: string[]; readonly suggesting: string[] } {
  const fixable: string[] = [];
  const suggesting: string[] = [];
  for (const [name, rule] of Object.entries(rules)) {
    if (rule.meta?.fixable !== undefined) fixable.push(name);
    if (rule.meta?.hasSuggestions === true) suggesting.push(name);
  }
  return { fixable, suggesting };
}

/** Lints a fixture with only its own rule enabled and returns that rule's messages. */
function lint(fixture: Fixture): LinterNS.LintMessage[] {
  const messages = new Linter().verify(
    fixture.code,
    {
      files: ['**'],
      plugins: { sh: shPlugin },
      language: 'sh/sh',
      ...(fixture.languageOptions ? { languageOptions: fixture.languageOptions } : {}),
      ...(fixture.settings ? { settings: fixture.settings } : {}),
      rules: { [`sh/${fixture.rule}`]: ['error', ...(fixture.options ?? [])] },
    },
    { filename: 'fixture.sh' },
  );
  return messages.filter((m) => m.ruleId === `sh/${fixture.rule}`);
}

/** The fixtures that exercise `rule`. */
function fixturesFor(rule: string): Fixture[] {
  return FIXTURES.filter((f) => f.rule === rule);
}

describe('the multibyte gate for fixers', () => {
  const { fixable, suggesting } = fixers();
  const fixerNames = [...new Set([...fixable, ...suggesting])].sort();

  it('finds the rules that declare an autofix or suggestions', () => {
    // The registry is non-empty and its fixers are a subset of it: a
    // discovery that silently found nothing would make every test below pass.
    expect(fixerNames.length).toBeGreaterThan(0);
    for (const name of fixerNames) expect(rules).toHaveProperty([name]);
  });

  it('has a fixture for no rule outside the registry or without a fixer', () => {
    for (const fixture of FIXTURES) {
      expect(rules, `${fixture.rule} is not a registered rule`).toHaveProperty([fixture.rule]);
      expect(fixerNames, `${fixture.rule} declares neither fixable nor hasSuggestions`).toContain(
        fixture.rule,
      );
    }
  });

  it('does not count non-ASCII that is only in comments', () => {
    // Emoji and CJK sit in comments on both sides of the `$name` edit; the code has none.
    const fixture = { code: '# 🎉 é\necho a $name b\n# 你好\n' };
    const [message] = lint({
      rule: 'quote-expansions',
      name: 'comments only',
      code: fixture.code,
    });
    const edit = message.suggestions?.[0]?.fix;
    expect(edit).toBeDefined();
    expect(surroundingProblem(fixture, edit?.range ?? [0, 0])).toBe(
      'no non-ASCII code before the edit',
    );
    // Code on one side only is still a failure on the other.
    const oneSided = { code: 'echo é $name b\n# 你好\n' };
    expect(surroundingProblem(oneSided, [7, 12])).toBe('no non-ASCII code after the edit');
  });

  for (const name of fixerNames) {
    describe(name, () => {
      it('has a multibyte fixture', () => {
        expect(fixturesFor(name).length, `${name} has no multibyte fixture`).toBeGreaterThan(0);
      });

      if (fixable.includes(name)) {
        it('has a multibyte fixture asserting its autofix output', () => {
          const withFix = fixturesFor(name).filter((f) => f.fix !== undefined);
          expect(withFix.length, `${name} is fixable but no fixture asserts a fix`).toBeGreaterThan(
            0,
          );
        });
      }

      if (suggesting.includes(name)) {
        it('has a multibyte fixture asserting its suggestion outputs', () => {
          const withSuggestions = fixturesFor(name).filter((f) => f.suggestions !== undefined);
          expect(
            withSuggestions.length,
            `${name} has suggestions but no fixture asserts them`,
          ).toBeGreaterThan(0);
        });
      }

      for (const fixture of fixturesFor(name)) {
        it(`${fixture.name}: exact output, non-ASCII on both sides of each edit`, () => {
          const messages = lint(fixture);
          expect(messages, 'exactly one report').toHaveLength(1);
          const [message] = messages;

          /** Asserts multibyte code surrounds `edit` (before is waived at offset 0). */
          const surrounded = (edit: { range: [number, number] }) => {
            expect(surroundingProblem(fixture, edit.range)).toBeUndefined();
            if (fixture.noCodeBefore !== undefined) {
              expect(fixture.noCodeBefore.length, 'a waiver states its reason').toBeGreaterThan(0);
            }
          };

          if (fixture.fix !== undefined) {
            expect(message.fix, 'the rule offers an autofix').toBeDefined();
            if (message.fix) {
              surrounded(message.fix);
              expect(applyEdit(fixture.code, message.fix)).toBe(fixture.fix);
            }
          } else {
            expect(
              message.fix,
              'the fixture does not assert an autofix the rule offers',
            ).toBeUndefined();
          }

          const suggestions = message.suggestions ?? [];
          expect(suggestions.map((s) => applyEdit(fixture.code, s.fix))).toEqual(
            fixture.suggestions ?? [],
          );
          for (const suggestion of suggestions) surrounded(suggestion.fix);
        });
      }
    });
  }
});
