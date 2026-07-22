/**
 * CI harness for https://github.com/mike-north/eslint-sh/issues/60 and
 * https://github.com/mike-north/eslint-sh/issues/62: every worked example in
 * the `eslint-sh` README's Troubleshooting section is executed against a
 * real ESLint 10 `Linter` (real plugin object, real flat config, real
 * `sh-ast` parser via `language: 'sh/sh'`) and the resulting message/error
 * text is asserted two ways — (1) it matches what the *real* linter
 * produces today, and (2) that same text appears verbatim in the shipped
 * README — so neither the doc nor the implementation can drift out from
 * under the other without failing this suite.
 *
 * Criterion -> test mapping:
 *  - issue #60 "the troubleshooting example uses a construct verified to
 *    genuinely fail under `dialect: 'posix'` today ... with the actual
 *    error output shown" -> `describe('the dialect example: arr=(1 2 3)
 *    under dialect: posix — issue #60')`, `it('fails to parse ...')`.
 *  - issue #60 "a CI test executes EVERY worked example in the README
 *    troubleshooting section against a real ESLint run and asserts the
 *    documented outcome" -> this whole file (every describe block below).
 *  - issue #60 "no shipped doc claims `[[ ... ]]` errors under posix until
 *    the parser actually rejects it" -> `it('[[ ... ]] under dialect: posix
 *    lints clean ...')` and the negative README-text assertion in the same
 *    describe block.
 *  - issue #62 "the troubleshooting entry is retitled by symptom" ->
 *    `describe('the missing-language entry is retitled by symptom — issue
 *    #62')`.
 *  - issue #62 "both failure modes are described with their verbatim error
 *    output and the one-line fix" -> `describe('the missing-language
 *    entry's two real failure modes — issue #62')`, both `it()`s.
 *
 * @see ../../eslint-sh/README.md — the "Troubleshooting" section this suite backs
 * @see https://eslint.org/docs/latest/extend/languages — flat-config `language`/
 *   `languageOptions` contract (the source of the "Unexpected key" crash
 *   asserted below: without a `language` selecting a custom `languageOptions`
 *   schema, ESLint validates `languageOptions` against its own built-in one)
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Linter } from 'eslint';
import type { Linter as LinterNS } from 'eslint';
import { describe, expect, it } from 'vitest';
import shPlugin from '../src/index.js';

const sh = String.raw;

const readmePath = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'eslint-sh',
  'README.md',
);
const readme = readFileSync(readmePath, 'utf8');

// A real newline (not the two-character `\n` sequence) — `sh` is
// `String.raw`, so a literal `\n` typed inside a fixture would survive as a
// backslash followed by the letter "n", which (unescaped in shell) collapses
// to a bare "n" and corrupts adjacent keywords (e.g. turns `fi` into `fin`).
// Fixtures below end with this constant instead, exactly as a real script
// file would end with a trailing newline.
const NL = '\n';

function verify(
  code: string,
  config: LinterNS.Config | LinterNS.Config[],
  filename = 'test.sh',
): LinterNS.LintMessage[] {
  const linter = new Linter();
  return linter.verify(code, config, { filename });
}

describe('the dialect example: arr=(1 2 3) under dialect: posix — issue #60', () => {
  it('fails to parse with the exact message the README quotes', () => {
    const messages = verify(sh`arr=(1 2 3)${NL}`, {
      files: ['**/*.sh'],
      plugins: { sh: shPlugin },
      language: 'sh/sh',
      languageOptions: { dialect: 'posix' },
    });

    expect(messages).toHaveLength(1);
    expect(messages[0]?.fatal).toBe(true);
    expect(messages[0]?.message).toBe(
      'Parsing error: arrays are a bash/mksh/zsh feature; tried parsing as posix',
    );
  });

  it("the README quotes this exact 'arrays are a bash/mksh/zsh feature' message verbatim", () => {
    expect(readme).toContain(
      'Parsing error: arrays are a bash/mksh/zsh feature; tried parsing as posix',
    );
  });

  it('[[ ... ]] under dialect: posix lints clean today (0 problems) — the old, false doc claim', () => {
    const messages = verify(sh`if [[ "$1" == "foo" ]]; then echo matched; fi${NL}`, {
      files: ['**/*.sh'],
      plugins: { sh: shPlugin },
      language: 'sh/sh',
      languageOptions: { dialect: 'posix' },
    });

    expect(messages).toHaveLength(0);
  });

  it('the README no longer claims `[[ ... ]]` errors under posix', () => {
    // The false claim this replaced read (roughly): "a construct that's
    // valid in one shell grammar (e.g. `[[ ... ]]` in bash) is a parse
    // error in another (e.g. posix)". Guard against it (or an equivalent
    // rephrasing) creeping back in.
    expect(readme).not.toMatch(/\[\[\s*\.\.\.\s*\]\][^\n]*(?:parse error|posix)/i);
  });
});

describe("the missing-language entry's two real failure modes — issue #62", () => {
  it(
    'mode (a) no languageOptions, no language key -> silent fallback to ' +
      "JS parsing, 'Parsing error: Unexpected token [', no mention of eslint-sh",
    () => {
      const messages = verify(sh`if [[ "$1" == "foo" ]]; then echo matched; fi${NL}`, {
        files: ['**/*.sh'],
        plugins: { sh: shPlugin },
        // deliberately no `language`, no `languageOptions`
      });

      expect(messages).toHaveLength(1);
      expect(messages[0]?.fatal).toBe(true);
      expect(messages[0]?.message).toBe('Parsing error: Unexpected token [');
      expect(messages[0]?.message).not.toMatch(/eslint-sh|sh-ast/i);
    },
  );

  it(
    'mode (b) languageOptions set but no language key -> hard crash, ' +
      'TypeError: Key "languageOptions": Unexpected key "dialect" found.',
    () => {
      expect(() => {
        verify(sh`if [[ "$1" == "foo" ]]; then echo matched; fi${NL}`, {
          files: ['**/*.sh'],
          plugins: { sh: shPlugin },
          languageOptions: { dialect: 'bash' },
          // deliberately no `language`
        });
      }).toThrow('Key "languageOptions": Unexpected key "dialect" found.');
    },
  );

  it('both verbatim error strings appear in the README', () => {
    expect(readme).toContain('Parsing error: Unexpected token [');
    expect(readme).toContain('Unexpected key "dialect" found.');
  });

  it("the README states the one-line fix: add language: 'sh/sh'", () => {
    expect(readme).toMatch(/set `language: 'sh\/sh'`|add `language: 'sh\/sh'`/);
  });
});

describe('the missing-language entry is retitled by symptom — issue #62', () => {
  it('the heading contains both error substrings so a symptom search lands on it', () => {
    // Scope to the Troubleshooting section's own content (from its heading
    // up to the next `## `-level heading, or end of file) before extracting
    // the first bullet heading, so this stays correct even if another bold
    // bullet list is added elsewhere in the README before Troubleshooting.
    const sectionStart = readme.indexOf('## Troubleshooting');
    expect(sectionStart).toBeGreaterThanOrEqual(0);
    const afterHeading = readme.slice(sectionStart + '## Troubleshooting'.length);
    const nextHeadingIndex = afterHeading.search(/\n## /);
    const troubleshootingSection =
      nextHeadingIndex === -1 ? afterHeading : afterHeading.slice(0, nextHeadingIndex);

    const headingMatch = /^-\s+\*\*(.+)\*\*/m.exec(troubleshootingSection);
    expect(headingMatch).not.toBeNull();
    const heading = headingMatch?.[1] ?? '';

    expect(heading).toContain('Parsing error: Unexpected token');
    expect(heading).toContain('Unexpected key "dialect"');
  });
});
