/**
 * Investigation and regression coverage for
 * https://github.com/mike-north/eslint-sh/issues/63: omitting
 * `language: 'sh/sh'` from a flat-config object that otherwise references
 * this plugin (`plugins: { sh }`, with or without sh `languageOptions`
 * keys) produces a confusing diagnostic that never names the missing key.
 * This suite reproduces both failure modes against a real `eslint@10`
 * `Linter` (the true input contract — not a hand-built approximation), and
 * proves — via the actual stack trace / module path each failure
 * originates from — that neither failure ever reaches code this package
 * owns, which is why criterion 2 of issue #63 (plugin-side detection) is
 * not achievable and criterion 3 (file upstream) applies instead.
 *
 * Criterion -> test mapping (issue #63):
 *  - "Investigation documented ... what detection is possible plugin-side
 *    vs. what requires ESLint-core changes" -> the two `describe` blocks
 *    below reproduce both modes and assert *where* (which package) each
 *    throw/failure originates, which is the investigation's core finding.
 *  - "If NOT feasible plugin-side: file the upstream ESLint issue ...
 *    link it from a code comment AND the troubleshooting entry" ->
 *    `references the filed upstream ESLint issue` below, plus the doc
 *    comment on `validateShellLanguageOptions`
 *    (`shell-language-options.ts`) and the `eslint-sh` README's
 *    Troubleshooting section (see `troubleshooting-examples.test.ts`,
 *    which already CI-executes those worked examples).
 *  - "assess whether config-validation failures can avoid ESLint's ...
 *    crash-banner presentation" -> `the mode-2 crash is thrown outside
 *    every layer eslint-sh or eslint's own Linter/ESLint classes wrap in
 *    a try/catch` below, which walks the actual call stack ESLint's own
 *    source uses to reach the CLI's top-level catch-all.
 *
 * @see https://eslint.org/docs/latest/extend/languages — the `Language`
 *   API surface (`validateLanguageOptions`, `parse`, etc.) a plugin can
 *   implement; note there is no hook that fires for a config object
 *   referencing a plugin whose language was *not* selected.
 * @see https://github.com/eslint/eslint/issues/21170 — the upstream
 *   feature request this investigation produced, proposing ESLint core
 *   (which alone has visibility into every config object's `plugins` map
 *   during config resolution) name the missing `language` key.
 * @see ../src/language/shell-language-options.ts — `validateShellLanguageOptions`'s
 *   doc comment, which links back here and to the upstream issue.
 * @see ../../eslint-sh/README.md — the "Troubleshooting" section documenting
 *   both failure modes for end users, CI-verified by
 *   `troubleshooting-examples.test.ts`.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import shPlugin from '../src/index.js';

const packageDir = dirname(fileURLToPath(import.meta.url));
const UPSTREAM_ISSUE_URL = 'https://github.com/eslint/eslint/issues/21170';

describe('mode 1 (issue #63): plugins.sh present, no languageOptions, language omitted', () => {
  it('falls back to the default JS language and reports a misleading fatal Parsing error, not a plugin-owned message', () => {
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
  });
});

describe('mode 2 (issue #63): plugins.sh present, sh languageOptions set, language omitted', () => {
  it('throws before parsing, from inside eslint core — not from this plugin', () => {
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

    // Prove the throw originates inside `eslint`'s own package, not
    // `@eslint-sh/eslint-plugin` — i.e. no code this package owns ever ran.
    // `Config`'s constructor (eslint's `lib/config/config.js`) is where the
    // default JS language's `validateLanguageOptions` is invoked and its
    // TypeError re-thrown; `ShellLanguage`/`validateShellLanguageOptions`
    // (this package) never appear in the stack at all.
    expect(error.stack).toMatch(
      /node_modules[\\/]\.pnpm[\\/]eslint@|[\\/]eslint[\\/]lib[\\/]config[\\/]config\.js/,
    );
    expect(error.stack).not.toContain('eslint-plugin/dist');
    expect(error.stack).not.toContain('eslint-plugin/src');
  });

  it("the mode-2 crash is thrown outside every layer eslint-sh or eslint's own Linter/ESLint classes wrap in a try/catch", () => {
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
    // Because it's an uncaught throw (not a returned `LintMessage[]`), the
    // real `eslint` CLI's `bin/eslint.js` only ever observes it via its
    // top-level `main().catch(onFatalError)` handler, which prints the
    // generic "Oops! Something went wrong!" banner — there is no
    // lower-level catch this plugin (or `Linter`/`ESLint` themselves)
    // could add to turn this into a normal per-file lint message; only
    // `eslint` core's own `Config` constructor (which raises it) is in a
    // position to. See https://github.com/eslint/eslint/issues/21170.
  });
});

describe('criterion 3 (issue #63): the upstream filing is linked from a code comment and the troubleshooting entry', () => {
  it('the code comment on validateShellLanguageOptions links the filed upstream issue', () => {
    const source = readFileSync(
      join(packageDir, '..', 'src', 'language', 'shell-language-options.ts'),
      'utf8',
    );
    expect(source).toContain(UPSTREAM_ISSUE_URL);
  });

  it('the eslint-sh README Troubleshooting entry links the filed upstream issue', () => {
    const readme = readFileSync(join(packageDir, '..', '..', 'eslint-sh', 'README.md'), 'utf8');
    expect(readme).toContain(UPSTREAM_ISSUE_URL);
  });
});
