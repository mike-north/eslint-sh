/**
 * CI harness for https://github.com/mike-north/eslint-sh/issues/60 and
 * https://github.com/mike-north/eslint-sh/issues/62: every worked example in
 * the `eslint-sh` README's Troubleshooting section is EXTRACTED from the
 * README itself (its `js` config fence, `sh` script fence, and `text`
 * error-output fence, in document order) and run through a real ESLint 10
 * `Linter` (real plugin object, real flat config, real `sh-ast` parser via
 * `language: 'sh/sh'`). The extracted, real linter output is then compared
 * against the extracted, documented error text — so if a future edit to the
 * README's example (script, config, or claimed error text) no longer
 * matches what the plugin actually does, this suite fails. This mirrors
 * `custom-rule-tutorial.test.ts`'s fence-extraction pattern (byte-identity
 * between the doc's fences and what's actually exercised) rather than
 * hardcoding independent copies of the examples.
 *
 * Criterion -> test mapping:
 *  - issue #60 "the troubleshooting example uses a construct verified to
 *    genuinely fail under `dialect: 'posix'` today ... with the actual
 *    error output shown" -> `describe('every worked example ...')`, the
 *    "the dialect example" case.
 *  - issue #60 "a CI test executes EVERY worked example in the README
 *    troubleshooting section against a real ESLint run and asserts the
 *    documented outcome" -> `describe('every worked example in the
 *    Troubleshooting section is extracted from the README and run for
 *    real')` (all three cases, driven off the extracted fences).
 *  - issue #60 "no shipped doc claims `[[ ... ]]` errors under posix until
 *    the parser actually rejects it" -> `describe('the [[ ... ]]-under-posix
 *    claim — issue #60')`.
 *  - issue #62 "the troubleshooting entry is retitled by symptom" ->
 *    `describe('the missing-language entry is retitled by symptom — issue
 *    #62')`.
 *  - issue #62 "both failure modes are described with their verbatim error
 *    output and the one-line fix" -> the "mode (a)" / "mode (b)" cases in
 *    `describe('every worked example ...')`, plus the one-line-fix
 *    assertion in `describe('the missing-language entry ...')`.
 *
 * @see ../../eslint-sh/README.md — the "Troubleshooting" section this suite backs
 * @see ./custom-rule-tutorial.test.ts — the fence-extraction/byte-identity
 *   pattern this suite mirrors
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

const readmePath = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'eslint-sh',
  'README.md',
);
const readme = readFileSync(readmePath, 'utf8');

/**
 * The Troubleshooting section's own content — from its `## Troubleshooting`
 * heading up to the next `## `-level heading (or end of file). Scoping to
 * this slice (rather than the whole README) keeps fence extraction and the
 * heading-substring check below correct even if unrelated fenced examples
 * or bold bullet lists exist elsewhere in the file.
 */
function extractTroubleshootingSection(fullReadme: string): string {
  const sectionStart = fullReadme.indexOf('## Troubleshooting');
  if (sectionStart === -1) {
    throw new Error("README is missing a '## Troubleshooting' heading");
  }
  const afterHeading = fullReadme.slice(sectionStart + '## Troubleshooting'.length);
  const nextHeadingIndex = afterHeading.search(/\n## /);
  return nextHeadingIndex === -1 ? afterHeading : afterHeading.slice(0, nextHeadingIndex);
}

const troubleshootingSection = extractTroubleshootingSection(readme);

/**
 * Strips the common leading whitespace shared by every non-blank line —
 * fenced code blocks nested inside Markdown list items are indented to
 * match their list item, which this suite's regex-based extraction below
 * captures verbatim; dedenting recovers the actual script/config/error text.
 */
function dedent(text: string): string {
  const lines = text.split('\n');
  const indents = lines
    .filter((line) => line.trim().length > 0)
    .map((line) => /^[ \t]*/.exec(line)?.[0].length ?? 0);
  const min = indents.length > 0 ? Math.min(...indents) : 0;
  return lines.map((line) => line.slice(min)).join('\n');
}

/**
 * Extracts every ```<lang> fenced code block's (dedented) content from
 * `section`, in document order.
 */
function extractFences(section: string, lang: string): string[] {
  const fenceRe = new RegExp('```' + lang + '\\n([\\s\\S]*?)\\n[ \\t]*```', 'g');
  return [...section.matchAll(fenceRe)].map((match) => dedent(match[1]));
}

const configFences = extractFences(troubleshootingSection, 'js');
const scriptFences = extractFences(troubleshootingSection, 'sh');
const errorFences = extractFences(troubleshootingSection, 'text');

/**
 * Builds a real flat-config array from a documented `js` config fence by
 * parsing (not `eval`-ing) the specific fields this section's examples use
 * — `language: 'sh/sh'` and `languageOptions: { dialect: '...' }` — and
 * wiring the real plugin object in for the `sh` reference the fence text
 * itself can't resolve outside a module. If the fence's `language`/
 * `languageOptions` text changes, the built config changes with it.
 */
function configFromFence(fence: string): LinterNS.Config[] {
  const hasFilesGlob = /files:\s*\[\s*'\*\*\/\*\.sh'\s*\]/.test(fence);
  const hasPlugins = /plugins:\s*\{\s*sh\s*\}/.test(fence);
  if (!hasFilesGlob || !hasPlugins) {
    throw new Error(`Troubleshooting config fence doesn't match the expected shape:\n${fence}`);
  }

  const config: LinterNS.Config = { files: ['**/*.sh'], plugins: { sh: shPlugin } };

  if (/language:\s*'sh\/sh'/.test(fence)) {
    (config as Record<string, unknown>).language = 'sh/sh';
  }

  const languageOptionsMatch = /languageOptions:\s*\{([^}]*)\}/.exec(fence);
  if (languageOptionsMatch) {
    const dialectMatch = /dialect:\s*'([^']+)'/.exec(languageOptionsMatch[1]);
    (config as Record<string, unknown>).languageOptions = dialectMatch
      ? { dialect: dialectMatch[1] }
      : {};
  }

  return [config];
}

function verify(
  code: string,
  config: LinterNS.Config[],
  filename = 'test.sh',
): LinterNS.LintMessage[] {
  const linter = new Linter();
  return linter.verify(code, config, { filename });
}

describe('every worked example in the Troubleshooting section is extracted from the README and run for real', () => {
  it('extracted exactly 3 config fences, 3 script fences, and 3 error fences', () => {
    // Pins the extraction itself: if a future edit adds/removes an example
    // (or breaks a fence's language tag), this fails loudly instead of the
    // `it.each` below silently iterating over fewer/more cases than intended.
    expect(configFences).toHaveLength(3);
    expect(scriptFences).toHaveLength(3);
    expect(errorFences).toHaveLength(3);
  });

  const cases = [
    { label: 'mode (a): no languageOptions, no language key -> silent JS fallback', throws: false },
    { label: 'mode (b): languageOptions set, no language key -> hard crash', throws: true },
    { label: 'the dialect example: arr=(1 2 3) under dialect: posix', throws: false },
  ];

  it.each(cases.map((c, index) => ({ ...c, index })))(
    'runs the extracted README example for $label and matches the extracted documented outcome',
    ({ index, throws }) => {
      const config = configFromFence(configFences[index] ?? '');
      const code = `${scriptFences[index] ?? ''}\n`;
      const documented = errorFences[index] ?? '';

      if (throws) {
        let caught: unknown;
        try {
          verify(code, config);
        } catch (error) {
          caught = error;
        }
        expect(caught).toBeInstanceOf(Error);
        const error = caught as Error;
        // The README shows the console-style "<ErrorName>: <message>" form;
        // `Error#message` alone omits the constructor-name prefix.
        expect(`${error.constructor.name}: ${error.message}`).toBe(documented);
      } else {
        const messages = verify(code, config);
        expect(messages).toHaveLength(1);
        expect(messages[0]?.fatal).toBe(true);
        expect(messages[0]?.message).toBe(documented);
      }
    },
  );
});

describe('the [[ ... ]]-under-posix claim — issue #60', () => {
  it('[[ ... ]] under dialect: posix lints clean today (0 problems) — the old, false doc claim', () => {
    const messages = verify(
      `if [[ "$1" == "foo" ]]; then echo matched; fi\n`,
      configFromFence(
        "export default [{ files: ['**/*.sh'], plugins: { sh }, language: 'sh/sh', languageOptions: { dialect: 'posix' } }];",
      ),
    );

    expect(messages).toHaveLength(0);
  });

  it('the README no longer claims `[[ ... ]]` errors under posix', () => {
    // The false claim this replaced read (roughly): "a construct that's
    // valid in one shell grammar (e.g. `[[ ... ]]` in bash) is a parse
    // error in another (e.g. posix)". Guard against it (or an equivalent
    // rephrasing) creeping back in.
    expect(troubleshootingSection).not.toMatch(/\[\[\s*\.\.\.\s*\]\][^\n]*(?:parse error|posix)/i);
  });
});

describe('the missing-language entry is retitled by symptom — issue #62', () => {
  it('the heading contains both error substrings so a symptom search lands on it', () => {
    const headingMatch = /^-\s+\*\*(.+)\*\*/m.exec(troubleshootingSection);
    expect(headingMatch).not.toBeNull();
    const heading = headingMatch?.[1] ?? '';

    expect(heading).toContain('Parsing error: Unexpected token');
    expect(heading).toContain('Unexpected key "dialect"');
  });

  it("states the one-line fix: add language: 'sh/sh'", () => {
    expect(troubleshootingSection).toMatch(/set `language: 'sh\/sh'`|add `language: 'sh\/sh'`/);
  });
});

describe('the languageOptions reference table reconciles with the dialect-enforcement caveat — issue #65 follow-up', () => {
  it("the dialect option's Effect cell describes partial enforcement, not blanket enforcement", () => {
    const tableSection = readme.slice(
      readme.indexOf('## `languageOptions` reference'),
      readme.indexOf('## Troubleshooting'),
    );
    const dialectRow = tableSection.split('\n').find((line) => line.startsWith('| `dialect`'));
    expect(dialectRow).toBeDefined();

    expect(dialectRow).toMatch(/partial/i);
    expect(dialectRow).toContain('sh-ast/blob/main/packages/sh-ast/README.md#dialect-enforcement');
  });

  // Issue #67 requires BOTH the `languageOptions` table row and the
  // Troubleshooting section to point at the durable `sh-ast` README anchor,
  // and requires the old (non-durable) PR link gone from the file entirely —
  // not just from the one row checked above. A row-only assertion would
  // still pass if the Troubleshooting link regressed back to the old
  // `sh-ast/pull/28` URL, so pin the whole-document outcome directly.
  it('both README references to dialect enforcement use the durable link, and no old PR link remains', () => {
    const durableUrl = 'sh-ast/blob/main/packages/sh-ast/README.md#dialect-enforcement';

    expect(readme.split(durableUrl)).toHaveLength(3);
    expect(readme).not.toContain('sh-ast/pull/28');
  });
});
