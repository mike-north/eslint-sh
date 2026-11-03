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
 *  - issue #103 "the README Troubleshooting section gains an entry titled by
 *    the symptom ... CI-executed by the existing harness" -> `describe('the
 *    non-shell-file entry is extracted from the README and run for real —
 *    issue #103')`.
 *
 *  - issue #100 "the canonical README quickstart shows a `files` example
 *    covering extensionless scripts with a pattern that actually matches
 *    them" -> `describe('the quickstart files globs lint an extensionless
 *    script — issue #100')`.
 *  - issue #100 "a new entry is titled by the symptom ... shows the failing
 *    glob, the working alternatives, and how to confirm with
 *    `npx eslint --print-config bin/deploy`" -> `describe('the
 *    extensionless-scripts entry — issue #100')`.
 *  - issue #100 "the failing glob is asserted to leave the file unlinted;
 *    the fixed glob is asserted to lint it, by asserting a shell parse
 *    succeeds" -> the "failing glob" / "fixed glob" cases in that same
 *    `describe`, through both `Linter` and the `ESLint` class that backs
 *    the CLI.
 *
 * @see ../../eslint-sh/README.md — the "Troubleshooting" section this suite backs
 * @see https://eslint.org/docs/latest/use/configure/configuration-files#specifying-files-and-ignores
 *   — `files` patterns ending in `*` or `/**` only apply to files another
 *   pattern already matched (the extensionless-scripts entry)
 * @see ./custom-rule-tutorial.test.ts — the fence-extraction/byte-identity
 *   pattern this suite mirrors
 * @see https://eslint.org/docs/latest/extend/languages — flat-config `language`/
 *   `languageOptions` contract (the source of the "Unexpected key" crash
 *   asserted below: without a `language` selecting a custom `languageOptions`
 *   schema, ESLint validates `languageOptions` against its own built-in one)
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint, Linter } from 'eslint';
import type { Linter as LinterNS } from 'eslint';
import { defineConfig } from 'eslint/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
 * One top-level Troubleshooting entry: from the `- **<title>` bullet that
 * starts with `title` up to the next top-level `- **` bullet (or the end of
 * the section). Entries whose examples don't fit the generic
 * config/script/error shape are driven by their own `describe` blocks
 * through this slice, so they don't shift the generic fence indices below.
 */
function extractEntry(section: string, title: string): string {
  const start = section.indexOf(`\n- **${title}`);
  if (start === -1) {
    throw new Error(`Troubleshooting section has no entry titled '${title}'`);
  }
  const rest = section.slice(start + 1);
  const next = rest.slice(1).search(/\n- \*\*/);
  return next === -1 ? rest : rest.slice(0, next + 1);
}

/**
 * Title of the Troubleshooting entry about extensionless scripts being
 * skipped (issue #100). Its examples are about which files ESLint lints at
 * all, not about a parse error, so a dedicated `describe` block tests it.
 */
const EXTENSIONLESS_ENTRY_TITLE = "My extensionless scripts aren't being linted.";

/** Titles of the entries tested by dedicated `describe` blocks instead of the generic cases. */
const DEDICATED_ENTRY_TITLES = [
  'Every JavaScript file reports a shell parsing error',
  EXTENSIONLESS_ENTRY_TITLE,
];

/** The Troubleshooting section without its dedicated entries: the generic cases' fence source. */
const genericSection = DEDICATED_ENTRY_TITLES.reduce(
  (section, title) => section.replace(extractEntry(section, title), ''),
  troubleshootingSection,
);

const extensionlessEntry = extractEntry(troubleshootingSection, EXTENSIONLESS_ENTRY_TITLE);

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

const configFences = extractFences(genericSection, 'js');
const scriptFences = extractFences(genericSection, 'sh');
const errorFences = extractFences(genericSection, 'text');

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

describe('the non-shell-file entry is extracted from the README and run for real — issue #103', () => {
  const title = 'Every JavaScript file reports a shell parsing error';
  const entry = extractEntry(troubleshootingSection, title);
  // In document order: the bare config, the linted JavaScript file, the fix.
  const [bareConfigFence, sourceFence, fixedConfigFence] = extractFences(entry, 'js');
  const [documentedError] = extractFences(entry, 'text');

  /**
   * Builds the config a fence describes. Only the two shapes this entry
   * documents are recognized, and anything else throws, so an edit to
   * either fence must be mirrored here rather than silently ignored.
   */
  function configFromPresetFence(fence: string): LinterNS.Config[] {
    const normalized = fence.replace(/\s+/g, ' ').trim();
    if (normalized === 'export default defineConfig([sh.configs.recommended]);') {
      return defineConfig([shPlugin.configs.recommended]);
    }
    if (
      normalized ===
      "export default defineConfig([{ files: ['**/*.sh'], extends: [sh.configs.recommended] }]);"
    ) {
      return defineConfig([{ files: ['**/*.sh'], extends: [shPlugin.configs.recommended] }]);
    }
    throw new Error(`Unrecognized preset config fence:\n${fence}`);
  }

  it('is titled by the symptom', () => {
    expect(troubleshootingSection).toContain(`- **${title}.**`);
  });

  it('extracted exactly 3 js fences and 1 text fence from the entry', () => {
    expect(extractFences(entry, 'js')).toHaveLength(3);
    expect(extractFences(entry, 'text')).toHaveLength(1);
  });

  it('the bare-preset config produces exactly the documented message on index.js', () => {
    const messages = verify(`${sourceFence}\n`, configFromPresetFence(bareConfigFence), 'index.js');

    expect(messages).toHaveLength(1);
    expect(messages[0]?.fatal).toBe(true);
    expect(messages[0]?.line).toBe(1);
    expect(messages[0]?.column).toBe(1);
    expect(messages[0]?.message).toBe(documentedError);
  });

  it('the documented fix lints index.js as JavaScript with no messages', () => {
    const messages = verify(
      `${sourceFence}\n`,
      configFromPresetFence(fixedConfigFence),
      'index.js',
    );

    expect(messages).toEqual([]);
  });

  it('negative: the documented fix still lints a .sh file as shell', () => {
    // `[[ ... ]]` fails JavaScript parsing, so zero messages means the shell language ran.
    // The shebang and strict mode keep the preset's own rules quiet on the file.
    const messages = verify(
      '#!/usr/bin/env bash\nset -euo pipefail\nif [[ "$1" == "foo" ]]; then echo matched; fi\n',
      configFromPresetFence(fixedConfigFence),
      'a.sh',
    );

    expect(messages).toEqual([]);
  });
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

/**
 * Valid bash that a JavaScript parser rejects (`if` must be followed by
 * `(` in JavaScript). Linting it with zero messages proves two things: a
 * config matched the file (otherwise ESLint warns "No matching
 * configuration found"), and the file was parsed as shell. The prologue
 * also satisfies recommended, keeping these assertions about file routing.
 */
const bashOnlyScript =
  '#!/usr/bin/env bash\nset -euo pipefail\nif [[ "$1" == "foo" ]]; then echo matched; fi\n';

/** The extensionless script every issue #100 example is about. */
const extensionlessScript = 'bin/deploy';

/**
 * Reads the single-quoted string literals of a fence's `files: [...]`
 * array. Parsing (not `eval`-ing) keeps the built config tied to the
 * fence text: change a glob in the README and the linted config changes.
 */
function filesFromFence(fence: string): string[] {
  const filesMatch = /files:\s*\[([^\]]*)\]/.exec(fence);
  if (!filesMatch) {
    throw new Error(`Config fence has no files array:\n${fence}`);
  }
  return [...filesMatch[1].matchAll(/'([^']*)'/g)].map((match) => match[1]);
}

/**
 * Builds the flat config an issue #100 example documents: the fence's own
 * `files` globs, with the shell language supplied by recommended or by an
 * explicit plugin/language pair. The canonical quickstart's complete module
 * is also executed verbatim by eslint-sh/test/readme-quickstart.test.ts;
 * this helper keeps the file-routing assertions shared with troubleshooting.
 */
function globConfigFromFence(fence: string): LinterNS.Config[] {
  if (/extends:\s*\[sh\.configs\.recommended\]/.test(fence)) {
    return defineConfig([
      { files: filesFromFence(fence), extends: [shPlugin.configs.recommended] },
    ]);
  }
  if (!/plugins:\s*\{\s*sh\s*\}/.test(fence) || !/language:\s*'sh\/sh'/.test(fence)) {
    throw new Error(`Config fence doesn't select the sh/sh language:\n${fence}`);
  }
  return globConfig(filesFromFence(fence));
}

function globConfig(files: string[]): LinterNS.Config[] {
  return [{ files, plugins: { sh: shPlugin }, language: 'sh/sh' }];
}

/**
 * What `Linter#verify` returns for a file no `files` pattern makes
 * lintable: a single non-fatal warning instead of any lint result.
 */
function expectUnlinted(messages: LinterNS.LintMessage[], filename: string): void {
  expect(messages).toEqual([
    {
      ruleId: null,
      severity: 1,
      message: `No matching configuration found for ${filename}.`,
      line: 0,
      column: 0,
    },
  ]);
}

describe('the quickstart files globs lint an extensionless script — issue #100', () => {
  const usageSection = readme.slice(
    readme.indexOf('## Usage'),
    readme.indexOf('## `languageOptions`'),
  );
  const quickstartFence = extractFences(usageSection, 'js')[0] ?? '';

  it('the quickstart config includes a glob that lints bin/deploy as shell', () => {
    expect(
      verify(bashOnlyScript, globConfigFromFence(quickstartFence), extensionlessScript),
    ).toEqual([]);
  });

  it('the quickstart globs still lint .sh and .bash files', () => {
    const config = globConfigFromFence(quickstartFence);
    expect(verify(bashOnlyScript, config, 'scripts/build.sh')).toEqual([]);
    expect(verify(bashOnlyScript, config, 'lib/util.bash')).toEqual([]);
  });

  it('a one-line comment in the quickstart explains why bin/* does not work', () => {
    const commentLines = quickstartFence
      .split('\n')
      .filter((line) => line.trim().startsWith('//') && line.includes('`bin/*`'));
    expect(commentLines).toHaveLength(1);
    expect(commentLines[0]).toContain('`bin/?*`');
  });
});

describe('the extensionless-scripts entry — issue #100', () => {
  const entryConfigFences = extractFences(extensionlessEntry, 'js');
  const entryCommandFences = extractFences(extensionlessEntry, 'sh');
  const failingFence = entryConfigFences[0] ?? '';
  const fixedFence = entryConfigFences[1] ?? '';

  /**
   * The working alternatives, read from the entry's nested bullet list
   * (`- \`<glob>\`: <what it matches>`), in document order.
   */
  const alternatives = [...extensionlessEntry.matchAll(/^[ \t]+- `([^`]+)`:/gm)].map(
    (match) => match[1],
  );

  it('is titled by the symptom', () => {
    expect(extensionlessEntry).toContain(`- **${EXTENSIONLESS_ENTRY_TITLE}**`);
  });

  it('shows exactly a failing config, a fixed config, and the --print-config command', () => {
    expect(entryConfigFences).toHaveLength(2);
    expect(filesFromFence(failingFence)).toEqual(['**/*.sh', 'bin/*']);
    expect(filesFromFence(fixedFence)).toEqual(['**/*.sh', 'bin/?*']);
    expect(entryCommandFences).toEqual(['npx eslint --print-config bin/deploy']);
  });

  it('lists the working alternatives', () => {
    expect(alternatives).toEqual(['bin/?*', 'bin/!(*.*)', 'bin/**/?*', 'bin/deploy']);
  });

  it('failing glob: bin/deploy is left unlinted', () => {
    expectUnlinted(
      verify(bashOnlyScript, globConfigFromFence(failingFence), extensionlessScript),
      extensionlessScript,
    );
  });

  it('failing glob: bin/build.sh in the same directory is still linted, which is why the skip goes unnoticed', () => {
    expect(verify(bashOnlyScript, globConfigFromFence(failingFence), 'bin/build.sh')).toEqual([]);
  });

  it('negative: bin/** fails the same way as bin/*', () => {
    expectUnlinted(
      verify(bashOnlyScript, globConfig(['**/*.sh', 'bin/**']), extensionlessScript),
      extensionlessScript,
    );
  });

  it('fixed glob: bin/deploy parses as shell with zero messages', () => {
    expect(verify(bashOnlyScript, globConfigFromFence(fixedFence), extensionlessScript)).toEqual(
      [],
    );
  });

  it('fixed glob: invalid shell in bin/deploy gets a shell parse error, not a JavaScript one', () => {
    const messages = verify(
      'if true; then\n',
      globConfigFromFence(fixedFence),
      extensionlessScript,
    );

    expect(messages).toHaveLength(1);
    expect(messages[0]?.fatal).toBe(true);
    expect(messages[0]?.message).toMatch(/^Parsing error: /);
    expect(messages[0]?.message).not.toMatch(/Unexpected token/);
  });

  it.each(['bin/?*', 'bin/!(*.*)', 'bin/**/?*', 'bin/deploy'])(
    'alternative %s lints bin/deploy as shell',
    (glob) => {
      expect(verify(bashOnlyScript, globConfig([glob]), extensionlessScript)).toEqual([]);
    },
  );

  // Valid JavaScript. Zero messages means ESLint's default JavaScript
  // config handled the file. When a shell config reaches a `.js` file,
  // the plugin's non-shell-file guard reports it as linted as shell.
  const jsOnlySource = 'const run = () => {};\n';

  it('bin/!(*.*) leaves bin/helper.js out, unlike bin/?*', () => {
    expect(verify(jsOnlySource, globConfig(['bin/!(*.*)']), 'bin/helper.js')).toEqual([]);

    const viaWildcard = verify(jsOnlySource, globConfig(['bin/?*']), 'bin/helper.js');
    expect(viaWildcard).toHaveLength(1);
    expect(viaWildcard[0]?.fatal).toBe(true);
    expect(viaWildcard[0]?.message).toMatch(/is being linted as shell/);
  });

  it('bin/**/?* reaches subdirectories and bin/?* does not', () => {
    expect(verify(bashOnlyScript, globConfig(['bin/**/?*']), 'bin/tools/release')).toEqual([]);
    expectUnlinted(
      verify(bashOnlyScript, globConfig(['bin/?*']), 'bin/tools/release'),
      'bin/tools/release',
    );
  });

  /**
   * The same two configs through the `ESLint` class, the engine behind the
   * `eslint` CLI. `--print-config <file>` prints
   * `JSON.stringify(await eslint.calculateConfigForFile(file))`, and
   * `eslint .` lints `eslint.lintFiles(['.'])`, so these assertions check
   * what the entry tells a CLI user to expect.
   */
  describe('through the ESLint class behind the CLI', () => {
    let projectDir = '';

    beforeAll(() => {
      projectDir = mkdtempSync(join(tmpdir(), 'eslint-sh-extensionless-'));
      mkdirSync(join(projectDir, 'bin'));
      writeFileSync(join(projectDir, 'bin', 'build.sh'), bashOnlyScript);
      writeFileSync(join(projectDir, extensionlessScript), bashOnlyScript);
    });

    afterAll(() => {
      rmSync(projectDir, { recursive: true, force: true });
    });

    function eslintFor(fence: string): ESLint {
      return new ESLint({
        cwd: projectDir,
        overrideConfigFile: true,
        overrideConfig: globConfigFromFence(fence),
      });
    }

    /** Runs `eslint .`: each linted file (relative, sorted) and every message. */
    async function lintProject(
      fence: string,
    ): Promise<{ files: string[]; messages: LinterNS.LintMessage[] }> {
      const results = await eslintFor(fence).lintFiles(['.']);
      return {
        files: results.map((result) => result.filePath.slice(projectDir.length + 1)).sort(),
        messages: results.flatMap((result) => result.messages),
      };
    }

    async function printedConfig(fence: string): Promise<string | undefined> {
      return JSON.stringify(await eslintFor(fence).calculateConfigForFile(extensionlessScript));
    }

    it('failing glob: `eslint .` skips bin/deploy with no warning', async () => {
      expect(await lintProject(failingFence)).toEqual({ files: ['bin/build.sh'], messages: [] });
    });

    it('failing glob: --print-config bin/deploy prints undefined', async () => {
      expect(String(await printedConfig(failingFence))).toBe('undefined');
    });

    it('fixed glob: `eslint .` lints bin/deploy with zero messages', async () => {
      expect(await lintProject(fixedFence)).toEqual({
        files: ['bin/build.sh', 'bin/deploy'],
        messages: [],
      });
    });

    it('fixed glob: --print-config bin/deploy prints a config with "language": "sh/sh"', async () => {
      const printed = await printedConfig(fixedFence);
      expect(printed).toBeDefined();
      expect((JSON.parse(printed ?? '{}') as { language?: unknown }).language).toBe('sh/sh');
    });
  });
});
