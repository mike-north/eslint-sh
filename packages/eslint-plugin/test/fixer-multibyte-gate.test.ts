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
 *   - a fixture's edit does not have non-ASCII text on both sides of its range
 *     (a fixture that only decorates the file, far from the edit, proves
 *     nothing about range arithmetic). An edit that begins at offset 0 has
 *     nothing before it, so only the text after it is required;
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
    name: 'inserts the prologue after a shebang line that carries emoji, before CJK text',
    code: '#!/bin/bash 🎉 é\necho "你好"\n',
    fix: '#!/bin/bash 🎉 é\nset -euo pipefail\necho "你好"\n',
  },
  {
    rule: 'prefer-local',
    name: 'inserts local before the first statement of a function, among emoji and CJK',
    code: '# 🎉 é\nf() {\n  x="你好"\n}\necho "日本"\n',
    fix: '# 🎉 é\nf() {\n  local x\n  x="你好"\n}\necho "日本"\n',
  },
  {
    rule: 'no-unused-declarations',
    name: 'removes one name from a declaration line between multibyte lines',
    code: '# 🎉\n# uses: jq curl\necho "你好" | jq .\n',
    settings: { sh: { declarationConvention: commentPragma } },
    fix: '# 🎉\n# uses: jq\necho "你好" | jq .\n',
  },
  {
    rule: 'no-unchecked-cd',
    name: 'appends || exit after a cd whose path is multibyte, before more multibyte text',
    code: 'echo 🎉; cd "/tmp/日本" # é\n',
    suggestions: ['echo 🎉; cd "/tmp/日本" || exit # é\n'],
  },
  {
    rule: 'compat/no-negative-array-index',
    name: 'rewrites a negative index among emoji and CJK text',
    code: 'echo "🎉 日本 é ${arr[-1]} 你好 🎉"\n',
    languageOptions: { dialect: 'bash', shellVersion: '4.0' },
    suggestions: ['echo "🎉 日本 é ${arr[$((${#arr[@]}-1))]} 你好 🎉"\n'],
  },
  {
    rule: 'compat/no-mapfile',
    name: 'replaces mapfile with a read loop between multibyte comments',
    code: '# 🎉\nmapfile -t lines < "入力.txt" # é\n',
    languageOptions: { dialect: 'bash', shellVersion: '3.2' },
    suggestions: [
      '# 🎉\n{ lines=(); while IFS= read -r || [ -n "$REPLY" ]; do lines+=("$REPLY"); done; } < "入力.txt" # é\n',
    ],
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

/** Whether `text` holds a character outside ASCII. */
function hasNonAscii(text: string): boolean {
  return /[^\u0000-\u007f]/u.test(text);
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

          /** Asserts non-ASCII text surrounds `edit` (before is waived at offset 0). */
          const surrounded = (edit: { range: [number, number] }) => {
            const [start, end] = edit.range;
            if (start > 0) {
              expect(hasNonAscii(fixture.code.slice(0, start)), 'non-ASCII before the edit').toBe(
                true,
              );
            }
            expect(hasNonAscii(fixture.code.slice(end)), 'non-ASCII after the edit').toBe(true);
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
