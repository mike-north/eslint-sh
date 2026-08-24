/**
 * Investigation and regression coverage for
 * https://github.com/mike-north/eslint-sh/issues/63: omitting
 * `language: 'sh/sh'` from a flat-config object that otherwise references
 * this plugin (`plugins: { sh }`, with or without sh `languageOptions`
 * keys) produces a confusing diagnostic that never names the missing key.
 * This suite reproduces both failure modes against a real `eslint@10`
 * `Linter` (the true input contract — not a hand-built approximation), and
 * proves — by spying directly on `ShellLanguage.prototype`'s four
 * `@eslint/core` `Language` hooks (`validateLanguageOptions`,
 * `normalizeLanguageOptions`, `parse`, `createSourceCode`) and asserting
 * none of them were called — that neither failure mode reaches a plugin
 * language hook, which is why criterion 2 of issue #63 (plugin-side
 * detection) is not achievable and criterion 3 (file upstream) applies
 * instead.
 *
 * A prior version of this suite tried to prove the same thing by pattern-
 * matching `error.stack`. That is unsound under flat-config composition:
 * `eslint`'s `Config` constructor (`lib/config/config.js`) wraps a
 * validator failure in a *new* `TypeError`, so the outer `.stack` only ever
 * shows `Config`'s own frame — it drops whichever frames actually threw,
 * including a plugin's, which survive only on `error.cause.stack`. Two
 * config entries that both match a file are merged by `eslint` (they are
 * not independent, either-or alternatives), so a real config can register
 * this plugin's language in one entry (`plugins: { sh }`, no `language`)
 * and select it in another (`language: 'sh/sh'`) — in which case
 * `validateShellLanguageOptions` on *this* plugin DOES run, and the outer
 * `error.stack` still only names `Config`'s frame, which would have
 * satisfied every one of the old assertions even though a plugin hook ran.
 * See `composition: two merged config entries` below, which pins that
 * scenario directly (reproduced against `eslint@10.7.0`).
 *
 * Criterion -> test mapping (issue #63, current revision):
 *  - "Investigation documented ... what detection is possible plugin-side
 *    vs. what requires ESLint-core changes" -> the `mode 1`/`mode 2`
 *    `describe` blocks below reproduce both modes and prove, via direct
 *    spies on every `ShellLanguage` hook relevant to the missing-language
 *    path, that none of them run — the investigation's core finding.
 *  - "If NOT feasible plugin-side: write a DRAFT upstream proposal
 *    (issue/RFC text) into the repo ... for Mike to review and file
 *    personally if he chooses. Do NOT file anything on eslint/eslint or
 *    any external repository." -> `criterion 3 (issue #63)` below, which
 *    asserts the draft lives at `design/upstream/missing-language-diagnostic.md`
 *    and is linked from the specific JSDoc block and the specific extracted
 *    Troubleshooting entry (not "somewhere in the file").
 *  - "assess whether config-validation failures can avoid ESLint's ...
 *    crash-banner presentation" -> `the mode-2 crash reaches no plugin-owned
 *    catch, at every layer eslint-sh ships or that this investigation
 *    exercised` below, which exercises `Linter#verify`, `ESLint#lintText`,
 *    and the real `eslint` CLI binary as a subprocess.
 *
 * Note: an earlier revision of this investigation filed the proposal
 * directly on `eslint/eslint` (since closed) before issue #63's acceptance
 * criteria were revised to require a repo-local draft instead. That
 * external filing is not treated as satisfying criterion 3 here — the
 * local draft is the deliverable this suite checks for.
 *
 * @see https://eslint.org/docs/latest/extend/languages — the `Language`
 *   API surface (`validateLanguageOptions`, `parse`, etc.) a plugin can
 *   implement; note there is no hook that fires for a config object
 *   referencing a plugin whose language was *not* selected by *any*
 *   config entry matching the same file.
 * @see ../../../design/upstream/missing-language-diagnostic.md — the draft
 *   upstream proposal this investigation produced, for Mike to review and
 *   file personally if he chooses.
 * @see ../src/language/shell-language-options.ts — `validateShellLanguageOptions`'s
 *   doc comment, which links back here and to the draft proposal.
 * @see ../../eslint-sh/README.md — the "Troubleshooting" section documenting
 *   both failure modes for end users, CI-verified by
 *   `troubleshooting-examples.test.ts`.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint, Linter } from 'eslint';
import { afterEach, describe, expect, it, vi } from 'vitest';
import shPlugin from '../src/index.js';
import { ShellLanguage } from '../src/language/shell-language.js';

const packageDir = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const UPSTREAM_DRAFT_PATH = 'design/upstream/missing-language-diagnostic.md';

/**
 * Spies on the four `@eslint/core` `Language` hooks relevant to the
 * missing-language path this suite exercises: config-resolution
 * (`validateLanguageOptions`, `normalizeLanguageOptions`) and parsing
 * (`parse`, `createSourceCode`). `ShellLanguage` also implements
 * `matchesSelectorClass` (file-extension routing, per
 * `packages/eslint-plugin/src/language/shell-language.ts`), which is not
 * spied here because it is not part of the config-resolution/parsing path
 * these failure modes short-circuit before reaching.
 */
function spyOnLanguageHooks() {
  return {
    validateLanguageOptions: vi.spyOn(ShellLanguage.prototype, 'validateLanguageOptions'),
    normalizeLanguageOptions: vi.spyOn(ShellLanguage.prototype, 'normalizeLanguageOptions'),
    parse: vi.spyOn(ShellLanguage.prototype, 'parse'),
    createSourceCode: vi.spyOn(ShellLanguage.prototype, 'createSourceCode'),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('mode 1 (issue #63): plugins.sh present, no languageOptions, language omitted', () => {
  it('falls back to the default JS language and reports a misleading fatal Parsing error, not a plugin-owned message', () => {
    const hooks = spyOnLanguageHooks();
    const linter = new Linter();
    const messages = linter.verify(
      'if [ -z "$1" ]; then\n  echo missing\nfi\n',
      { files: ['**/*.sh'], plugins: { sh: shPlugin } },
      { filename: 'test.sh' },
    );

    expect(messages).toHaveLength(1);
    expect(messages[0]?.fatal).toBe(true);
    // The message never names `language`, `sh/sh`, or the plugin — it's
    // produced entirely by ESLint's default JS parser (espree), not this
    // plugin's `ShellLanguage.parse` (which would report a `sh-ast`
    // ShParseError message instead — see `parse-errors.test.ts`).
    expect(messages[0]?.message).toMatch(/^Parsing error:/);
    expect(messages[0]?.message).not.toMatch(/sh\/sh|language|dialect/i);

    // Direct proof (not stack-sniffing): none of `ShellLanguage`'s four
    // `Language` hooks were ever invoked — `parse` in particular, since
    // this mode's fallback happens in ESLint's *parsing* layer, not its
    // config-validation layer (mode 2, below).
    expect(hooks.validateLanguageOptions).not.toHaveBeenCalled();
    expect(hooks.normalizeLanguageOptions).not.toHaveBeenCalled();
    expect(hooks.parse).not.toHaveBeenCalled();
    expect(hooks.createSourceCode).not.toHaveBeenCalled();
  });
});

describe('mode 2 (issue #63): plugins.sh present, sh languageOptions set, language omitted', () => {
  it('throws before parsing, and never reaches a ShellLanguage hook', () => {
    const hooks = spyOnLanguageHooks();
    const linter = new Linter();

    let caught: unknown;
    try {
      linter.verify(
        'echo hi\n',
        {
          files: ['**/*.sh'],
          plugins: { sh: shPlugin },
          languageOptions: { dialect: 'bash' },
        },
        { filename: 'test2.sh' },
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(TypeError);
    const error = caught as TypeError;
    // eslint's own default-JS-language schema rejects the unrecognized
    // `dialect` key; the message never names `sh/sh` or `language`.
    expect(error.message).toBe('Key "languageOptions": Unexpected key "dialect" found.');

    // Direct proof the throw happens before ESLint ever resolves a
    // `ShellLanguage` hook for this config object: no hook was called.
    expect(hooks.validateLanguageOptions).not.toHaveBeenCalled();
    expect(hooks.normalizeLanguageOptions).not.toHaveBeenCalled();
    expect(hooks.parse).not.toHaveBeenCalled();
    expect(hooks.createSourceCode).not.toHaveBeenCalled();
  });

  it('the mode-2 crash reaches no plugin-owned catch, at every layer eslint-sh ships or that this investigation exercised', () => {
    // `Linter#verify` (the public entry point this package's consumers and
    // this test both call) does not catch this TypeError anywhere on its
    // path to `FlatConfigArray#getConfig` -> `new Config(...)` -> the
    // default JS language's `validateLanguageOptions`. Demonstrated
    // directly: `linter.verify` itself re-throws synchronously rather than
    // returning a fatal lint message the way a parse error would.
    const linter = new Linter();
    expect(() =>
      linter.verify(
        'echo hi\n',
        {
          files: ['**/*.sh'],
          plugins: { sh: shPlugin },
          languageOptions: { dialect: 'bash' },
        },
        { filename: 'test3.sh' },
      ),
    ).toThrow(TypeError);
  });

  it('ESLint#lintText also propagates the crash uncaught (rejects), rather than returning a lint result', async () => {
    const eslint = new ESLint({
      overrideConfigFile: true,
      overrideConfig: [
        { files: ['**/*.sh'], plugins: { sh: shPlugin }, languageOptions: { dialect: 'bash' } },
      ],
    });

    await expect(eslint.lintText('echo hi\n', { filePath: 'test4.sh' })).rejects.toThrow(
      'Key "languageOptions": Unexpected key "dialect" found.',
    );
  });

  it('the real eslint CLI binary surfaces the generic "Oops!" crash banner and exits 2, not a per-file lint report', () => {
    // Runs the actual `eslint` binary (not `ESLint`/`Linter` called
    // in-process) against a real flat config on disk, referencing this
    // package's built `dist/index.js` the way an installed consumer would.
    // This is the true user-facing outcome mode 2 produces: not an
    // approximation of it.
    const projectDir = mkdtempSync(join(tmpdir(), 'eslint-sh-mode2-cli-'));
    try {
      const pluginEntry = join(packageDir, '..', 'dist', 'index.js');
      writeFileSync(
        join(projectDir, 'eslint.config.mjs'),
        `import sh from ${JSON.stringify(pluginEntry)};\n` +
          `export default [{ files: ['**/*.sh'], plugins: { sh }, languageOptions: { dialect: 'bash' } }];\n`,
      );
      writeFileSync(join(projectDir, 'test.sh'), 'echo hi\n');

      const cliEntry = join(dirname(require.resolve('eslint/package.json')), 'bin', 'eslint.js');

      const result = spawnSync(process.execPath, [cliEntry, 'test.sh', '--no-ignore'], {
        cwd: projectDir,
        encoding: 'utf8',
      });
      const output = `${result.stdout}\n${result.stderr}`;

      expect(result.status).toBe(2);
      expect(output).toContain('Oops! Something went wrong!');
      expect(output).toContain('Key "languageOptions": Unexpected key "dialect" found.');
    } finally {
      rmSync(projectDir, { recursive: true, force: true });
    }
  });
});

describe('composition (issue #63 follow-up): two config entries that both match a file are merged, not either-or', () => {
  it('registering the plugin in one entry and selecting language: "sh/sh" in another DOES reach validateLanguageOptions', () => {
    // Reproduces the scenario that falsifies a too-absolute reading of
    // "an entry that omits `language` never reaches the validator": here,
    // *no single* config entry both registers the plugin's languageOptions
    // AND sets `language: 'sh/sh'` — that's split across two entries that
    // both match `test.sh` — yet eslint's flat-config resolution merges
    // them into one resolved config whose `language` IS `sh/sh`, so
    // `ShellLanguage.validateLanguageOptions` (this plugin's own code)
    // runs and produces the plugin-owned dialect error.
    const hooks = spyOnLanguageHooks();
    const linter = new Linter();

    let caught: unknown;
    try {
      linter.verify(
        'echo hi\n',
        [
          {
            files: ['**/*.sh'],
            plugins: { sh: shPlugin },
            languageOptions: { dialect: 'not-real' },
          },
          { files: ['**/*.sh'], language: 'sh/sh' },
        ],
        { filename: 'test.sh' },
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(TypeError);
    const error = caught as TypeError;
    // The plugin-owned message (from `validateShellLanguageOptions`), not
    // eslint core's generic "Unexpected key" message from mode 2 above —
    // proof this really did resolve to `ShellLanguage`, not the default JS
    // language.
    expect(error.message).toContain('@eslint-sh/eslint-plugin');
    expect(error.message).toContain('languageOptions.dialect must be one of');

    expect(hooks.validateLanguageOptions).toHaveBeenCalled();
  });
});

describe('criterion 3 (issue #63): a draft upstream proposal exists in-repo and is linked from a code comment and the troubleshooting entry', () => {
  const repoRoot = join(packageDir, '..', '..', '..');

  /**
   * Extracts the JSDoc block immediately preceding
   * `export function validateShellLanguageOptions` — the specific comment
   * criterion 3 requires the draft-proposal link to live in, not "anywhere
   * in the file" (which would still pass if the link moved to an unrelated
   * comment elsewhere in the module).
   */
  function extractValidateShellLanguageOptionsDoc(source: string): string {
    const fnIndex = source.indexOf('export function validateShellLanguageOptions');
    if (fnIndex === -1) {
      throw new Error('shell-language-options.ts is missing validateShellLanguageOptions');
    }
    const beforeFn = source.slice(0, fnIndex);
    const docStart = beforeFn.lastIndexOf('/**');
    const docEnd = beforeFn.lastIndexOf('*/');
    if (docStart === -1 || docEnd === -1 || docEnd < docStart) {
      throw new Error('validateShellLanguageOptions has no preceding JSDoc block');
    }
    return beforeFn.slice(docStart, docEnd + '*/'.length);
  }

  /**
   * Extracts the specific Troubleshooting bullet entry documenting the
   * missing-`language` failure modes — from its `- **Getting ...` heading
   * up to (but not including) the next top-level `- **` bullet — mirroring
   * `troubleshooting-examples.test.ts`'s section-extraction pattern rather
   * than asserting against the whole README.
   */
  function extractMissingLanguageEntry(readme: string): string {
    const sectionStart = readme.indexOf('## Troubleshooting');
    if (sectionStart === -1) {
      throw new Error("README is missing a '## Troubleshooting' heading");
    }
    const section = readme.slice(sectionStart);
    const entryStart = section.indexOf('- **Getting `Parsing error:');
    if (entryStart === -1) {
      throw new Error(
        "Troubleshooting section is missing the 'Getting `Parsing error: ...`' entry",
      );
    }
    const afterEntryStart = section.slice(entryStart + 1);
    const nextBulletIndex = afterEntryStart.search(/\n- \*\*/);
    return nextBulletIndex === -1
      ? section.slice(entryStart)
      : section.slice(entryStart, entryStart + 1 + nextBulletIndex);
  }

  it('a draft upstream proposal document exists in the repo at the expected path', () => {
    const draft = readFileSync(join(repoRoot, UPSTREAM_DRAFT_PATH), 'utf8');
    // Structural checks against issue #63's own wording of criterion 3
    // ("write a DRAFT upstream proposal (issue/RFC text) into the repo"),
    // not a snapshot of the file's current prose: the draft must describe
    // the problem being proposed upstream and contain a concrete proposal,
    // and must not itself claim to have been filed on an external tracker.
    expect(draft).toMatch(/^# .*upstream proposal/im);
    expect(draft).toContain('## Proposal');
    // Criterion 3 requires a DRAFT, not a record of an external filing;
    // the document must self-identify as a draft awaiting review.
    expect(draft).toMatch(/status:\s*draft/i);
  });

  it('the JSDoc immediately preceding validateShellLanguageOptions links the in-repo draft proposal', () => {
    const source = readFileSync(
      join(packageDir, '..', 'src', 'language', 'shell-language-options.ts'),
      'utf8',
    );
    const doc = extractValidateShellLanguageOptionsDoc(source);
    expect(doc).toContain(UPSTREAM_DRAFT_PATH);
  });

  it('the extracted missing-language Troubleshooting entry links the in-repo draft proposal', () => {
    const readme = readFileSync(join(packageDir, '..', '..', 'eslint-sh', 'README.md'), 'utf8');
    const entry = extractMissingLanguageEntry(readme);
    expect(entry).toContain('missing-language-diagnostic.md');
  });
});
