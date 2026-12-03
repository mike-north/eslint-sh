/**
 * Coverage for https://github.com/mike-north/eslint-sh/issues/37: a
 * complete, copy-paste-runnable custom-rule tutorial with a
 * `{ meta, create(context) }` rule wired into flat config.
 *
 * Every assertion below imports and runs the *real*, shipped example files
 * (`docs/examples/no-rm-rf-rule.mjs`, `docs/examples/eslint.config.mjs`) —
 * not a reconstruction of their shape — through a real `eslint` `Linter`,
 * so "copy-paste this tutorial" is genuinely tested end to end.
 *
 * Criterion → test mapping:
 *   - A full rule module and the exact `eslint.config.mjs` wiring -> `describe('tutorial code fences
 *     match the shipped example files (no drift)')` (mechanical
 *     text-equality between the doc's fences and `docs/examples/*`) plus
 *     `describe('the shipped example config actually runs')` (the real
 *     `docs/examples/eslint.config.mjs` default export, run through a real
 *     `Linter`).
 *   - "the rule fires on a fixture script, and does not fire on a clean
 *     one" -> `describe('the rule fires exactly as the tutorial claims')`.
 *   - Issue #108: the "every command in the file" example
 *     (`docs/examples/no-curl-in-functions-rule.mjs`), built on
 *     `ShellSourceCode#getCommandInventory`, matches its fence and reports what
 *     step 5 says -> `describe('the every-command example (step 5)')`.
 *   - Issue #109: the "report on an operator" example
 *     (`docs/examples/no-and-or-as-if-rule.mjs`), built on
 *     `ShellSourceCode#getSyntax` and `#getIndexFromSyntaxPos`, matches its
 *     fence and reports exactly the `&&` step 6 names
 *     -> `describe('the report-on-an-operator example (step 6)')`.
 *   - Issue #110: the "printed fix" example
 *     (`docs/examples/no-backticks-rule.mjs`), built on
 *     `ShellSourceCode#getEditableSyntax` and `#getPrintedReplacement`,
 *     matches its fence, fixes exactly what step 8 shows, and the step's
 *     nested-`if` formatting example is the real fixed output
 *     -> `describe('the printed-fix example (step 8)')`.
 *   - Issue #189, criterion 6: every example is built with the public
 *     `defineShellRule` and so declares `meta.languages: ['sh/sh']`
 *     -> `describe('every example is a defineShellRule rule (step 2)')`; the
 *     position-based text edit example, and the printed fix it is compared
 *     with, produce exactly what step 9 shows
 *     -> `describe('the position-based text edit example (step 9)')`; the
 *     TypeScript example type-checks against the published declarations and
 *     reports what step 10 says
 *     -> `describe('the TypeScript example (step 10)')`.
 *   - Issue #212: the `RuleTester` example
 *     (`docs/examples/no-backticks-rule-tester.mjs`) matches its fence, passes in
 *     a fresh Node process, fails on a wrong fixer or suggestion output, and
 *     fails as step 11 says without `language` or the plugin
 *     -> `describe('the RuleTester example (step 11)')`.
 *
 * @see ../docs/custom-rule-tutorial.md — the tutorial this suite backs
 * @see ../docs/examples/no-rm-rf-rule.mjs — the shipped, canonical rule module
 * @see ../docs/examples/eslint.config.mjs — the shipped, canonical flat config
 * @see ../docs/examples/no-curl-in-functions-rule.mjs — the shipped every-command rule
 * @see ../docs/examples/no-and-or-as-if-rule.mjs — the shipped report-on-an-operator rule
 * @see https://github.com/mike-north/eslint-sh/issues/108
 * @see ../docs/examples/no-backticks-rule.mjs — the shipped printed-fix rule
 * @see https://github.com/mike-north/eslint-sh/issues/109
 * @see https://github.com/mike-north/eslint-sh/issues/110
 * @see https://www.shellcheck.net/wiki/SC2015 — `A && B || C` is not if-then-else
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint, Linter } from 'eslint';
import type { Linter as LinterNS, Rule } from 'eslint';
import shPlugin, { defineShellRule } from '../src/index.js';
import type { ShellNodeOf, ShellSourceCode } from '../src/index.js';
import * as syntax from 'sh-ast';
import { describe, expect, it } from 'vitest';
import { typeFixtureDiagnostics } from './type-fixture.js';

const sh = String.raw;

const testDir = dirname(fileURLToPath(import.meta.url));
const docsDir = join(testDir, '..', 'docs');
const examplesDir = join(docsDir, 'examples');

const tutorialMarkdown = readFileSync(join(docsDir, 'custom-rule-tutorial.md'), 'utf8');
const canonicalRuleSource = readFileSync(join(examplesDir, 'no-rm-rf-rule.mjs'), 'utf8').trimEnd();
const canonicalConfigSource = readFileSync(
  join(examplesDir, 'eslint.config.mjs'),
  'utf8',
).trimEnd();

/**
 * Extracts every ```mjs fenced code block from the tutorial markdown, in
 * document order.
 */
function readMjsFences(): string[] {
  return [...tutorialMarkdown.matchAll(/```mjs\n([\s\S]*?)\n```/g)].map((match) => match[1]);
}

// Real, dynamic imports of the shipped example files — the same files the
// tutorial's code fences quote and `docs/examples/` ships to consumers.
// Both are plain `.mjs` with no type declarations, so the import result is
// `any`; the explicit `as` assertions below are a deliberate, one-time
// "trust this shape" boundary, not an implicit any-flow.
const noRmRfModule = (await import('../docs/examples/no-rm-rf-rule.mjs')) as { default: unknown };
const configModule = (await import('../docs/examples/eslint.config.mjs')) as {
  default: LinterNS.Config[];
};
const noCurlInFunctionsModule =
  (await import('../docs/examples/no-curl-in-functions-rule.mjs')) as {
    default: Rule.RuleModule;
  };
const noAndOrAsIfModule = (await import('../docs/examples/no-and-or-as-if-rule.mjs')) as {
  default: Rule.RuleModule;
};
const noBackticksModule = (await import('../docs/examples/no-backticks-rule.mjs')) as {
  default: Rule.RuleModule;
};
const canonicalPrintedFixSource = readFileSync(
  join(examplesDir, 'no-backticks-rule.mjs'),
  'utf8',
).trimEnd();
const canonicalOperatorSource = readFileSync(
  join(examplesDir, 'no-and-or-as-if-rule.mjs'),
  'utf8',
).trimEnd();
const noFunctionKeywordModule = (await import('../docs/examples/no-function-keyword-rule.mjs')) as {
  default: Rule.RuleModule;
};
const noListedCommandsModule = (await import('../docs/examples/no-listed-commands-rule.js')) as {
  default: Rule.RuleModule;
};
const canonicalTextEditSource = readFileSync(
  join(examplesDir, 'no-function-keyword-rule.mjs'),
  'utf8',
).trimEnd();
const canonicalTypeScriptSource = readFileSync(
  join(examplesDir, 'no-listed-commands-rule.ts'),
  'utf8',
).trimEnd();
const canonicalEveryCommandSource = readFileSync(
  join(examplesDir, 'no-curl-in-functions-rule.mjs'),
  'utf8',
).trimEnd();

function verifyWithExampleConfig(code: string, filename = 'test.sh'): LinterNS.LintMessage[] {
  const linter = new Linter();
  return linter.verify(code, configModule.default, { filename });
}

describe('tutorial code fences match the shipped example files (no drift) — criterion 1', () => {
  it("the tutorial's rule-module fence is byte-for-byte identical to docs/examples/no-rm-rf-rule.mjs", () => {
    const fences = readMjsFences();
    expect(fences[0]?.trimEnd()).toBe(canonicalRuleSource);
  });

  it("the tutorial's eslint.config.mjs fence is byte-for-byte identical to docs/examples/eslint.config.mjs", () => {
    const fences = readMjsFences();
    expect(fences[1]?.trimEnd()).toBe(canonicalConfigSource);
  });

  it('the tutorial links to the selector cookbook', () => {
    expect(tutorialMarkdown).toContain('./selectors.md');
  });

  it('docs/examples/eslint.config.mjs wires the sh plugin, the tutorial rule, and the shell files glob', () => {
    // Assert against the shipped file's real text, not a substring probe
    // against the doc — the doc is already proven byte-identical to this
    // file above, so this pins down the specific wiring both must show.
    expect(canonicalConfigSource).toMatch(
      /files:\s*\[\s*'\*\*\/\*\.sh',\s*'\*\*\/\*\.bash',\s*'bin\/\?\*'\s*\]/,
    );
    expect(canonicalConfigSource).toMatch(/plugins:\s*\{[^}]*\bsh\b/);
    expect(canonicalConfigSource).toContain("language: 'sh/sh'");
    expect(canonicalConfigSource).toMatch(
      /'my-rules':\s*\{\s*rules:\s*\{\s*'no-rm-rf':\s*noRmRf\s*\}\s*\}/,
    );
    expect(canonicalConfigSource).toContain("'my-rules/no-rm-rf': 'error'");
    expect(canonicalConfigSource).toMatch(/import\s+noRmRf\s+from\s+'\.\/no-rm-rf-rule\.mjs'/);
  });
});

describe('the shipped example config actually runs — criterion 1', () => {
  it('docs/examples/eslint.config.mjs default-exports a real flat config array that registers the rule', () => {
    expect(Array.isArray(configModule.default)).toBe(true);
    expect(configModule.default).toHaveLength(1);
  });

  it('the rule module default-exports the {meta, create} shape docs/custom-rule-tutorial.md describes', () => {
    const rule = noRmRfModule.default as {
      meta: { type: string; messages: Record<string, string> };
      create: unknown;
    };
    expect(rule.meta.type).toBe('problem');
    expect(typeof rule.meta.messages.rmRf).toBe('string');
    expect(typeof rule.create).toBe('function');
  });

  // Issue #100: the tutorial config uses the README quickstart's pattern
  // for extensionless scripts. `bin/*` would leave `bin/deploy` unlinted.
  it('fires the rule on the extensionless bin/deploy through the shipped config', () => {
    const messages = verifyWithExampleConfig(sh`rm -rf "$BUILD_DIR"\n`, 'bin/deploy');

    expect(messages.some((m) => m.fatal)).toBe(false);
    expect(messages.map((m) => m.ruleId)).toEqual(['my-rules/no-rm-rf']);
  });

  it('registers and fires the rule through docs/examples/eslint.config.mjs, unmodified', () => {
    const messages = verifyWithExampleConfig(sh`rm -rf "$BUILD_DIR"\n`);

    expect(messages.some((m) => m.fatal)).toBe(false);
    expect(messages).toHaveLength(1);
  });
});

describe('the rule fires exactly as the tutorial claims — criterion 2', () => {
  it('selects the step 3 config even when the step 1 config is present', async () => {
    const step4 = tutorialMarkdown.split('## 4.')[1]?.split('## 5.')[0];
    expect(step4).toContain('`npx eslint --config eslint.config.mjs script.sh`');

    const eslint = new ESLint({ cwd: examplesDir, overrideConfigFile: 'eslint.config.mjs' });
    const [result] = await eslint.lintText('rm -rf "$BUILD_DIR"\n', { filePath: 'script.sh' });
    expect(result.messages.map(({ ruleId, line, column }) => [ruleId, line, column])).toEqual([
      ['my-rules/no-rm-rf', 1, 1],
    ]);
  });

  it('fires on `rm -rf <path>`, reporting the documented message at a real location', () => {
    const fixture = sh`rm -rf "$BUILD_DIR"\n`;

    const messages = verifyWithExampleConfig(fixture);

    expect(messages.some((m) => m.fatal)).toBe(false);
    expect(messages).toHaveLength(1);
    expect(messages[0]?.message).toBe(
      'Avoid `rm -rf`; it silently deletes data with no confirmation. Prefer a scoped, reviewed removal.',
    );
    expect(messages[0]?.line).toBe(1);
    expect(messages[0]?.column).toBe(1);
  });

  it.each([
    ['"rm" -rf build', 1, 5],
    [String.raw`\rm -rf build`, 1, 4],
    ['/bin/rm -rf build', 1, 8],
    ['"$dir"/rm -rf build', 1, 10],
    ['timeout 5 env /bin/rm -rf build', 15, 22],
  ])('reports the effective rm word in %s', (fixture, column, endColumn) => {
    const messages = verifyWithExampleConfig(fixture);
    expect(messages.map((message) => [message.ruleId, message.column, message.endColumn])).toEqual([
      ['my-rules/no-rm-rf', column, endColumn],
    ]);
  });

  it('fires on the combined-flag spelling `rm -fr <path>` too', () => {
    const messages = verifyWithExampleConfig(sh`rm -fr build\n`);

    expect(messages.some((m) => m.fatal)).toBe(false);
    expect(messages).toHaveLength(1);
  });

  // Recursive removal and force are invocation-wide short options: their
  // spelling across static words must not change whether the example reports.
  describe('recursive and force flags across words', () => {
    it.each([
      'rm -r -f build',
      'rm -f -r build',
      'rm -R -f build',
      'rm -ir -vf build',
      'rm build -rf',
      'rm -r -f -- build',
      'rm "-r" \'-f\' build',
      'rm -r -r -f -f build',
    ])('reports exactly once for `%s`', (fixture: string) => {
      const messages = verifyWithExampleConfig(`${fixture}\n`);

      expect(messages.some((message) => message.fatal)).toBe(false);
      expect(messages.map((message) => message.ruleId)).toEqual(['my-rules/no-rm-rf']);
      expect(messages[0]?.messageId).toBe('rmRf');
    });

    // Only statically known short options before `--` supply evidence.
    // Uppercase R is recursive; uppercase F is not the force option.
    it.each([
      'rm -r build',
      'rm -f build',
      'rm -r -r build',
      'rm -f -f build',
      'rm --recursive --force x',
      'rm -r --force x',
      'rm -rF build',
      'rm -R -F build',
      'rm -- -r -f',
      'rm -r -- -f',
      'rm -f -- -r',
      'rm -r -"$MODE"f build',
      'rm -r"$MODE" -f build',
      'rm -r filename-with-f',
      'rm filename-with-r -f',
      'echo -r -f build',
    ])('does not report for `%s`', (fixture: string) => {
      expect(verifyWithExampleConfig(`${fixture}\n`)).toEqual([]);
    });
  });

  it('does not fire on a clean script with no `rm -rf`/`rm -fr` invocation', () => {
    const fixture = sh`echo "building..."
mkdir -p "$BUILD_DIR"
rm "$BUILD_DIR/stale.log"
`;

    const messages = verifyWithExampleConfig(fixture);

    expect(messages.some((m) => m.fatal)).toBe(false);
    expect(messages).toHaveLength(0);
  });

  it('does not fire on an unrelated command that merely mentions "rf" or "rm" in an argument', () => {
    const fixture = sh`echo rm-rf-is-not-a-flag\n`;

    const messages = verifyWithExampleConfig(fixture);

    expect(messages.some((m) => m.fatal)).toBe(false);
    expect(messages).toHaveLength(0);
  });

  describe('static-word resolution (design/PACKAGES.md static-word contract)', () => {
    it('does not fire when the command word itself is dynamic (e.g. `r"$CMD"m -rf build`)', () => {
      // The command word contains a ParamExp, so it is not statically
      // "rm" — a rule using resolveWord must not invent a match, even
      // though the *concatenated* text would happen to spell "rm".
      const messages = verifyWithExampleConfig(sh`r"$CMD"m -rf build\n`);

      expect(messages.some((m) => m.fatal)).toBe(false);
      expect(messages).toHaveLength(0);
    });

    it('does not fire when a flag word is partly dynamic (e.g. `rm -r"$MODE"f build`)', () => {
      // The flag word contains a ParamExp mid-word; its static text is
      // unknown, so it must not be treated as a match for "-rf"/"-fr".
      const messages = verifyWithExampleConfig(sh`rm -r"$MODE"f build\n`);

      expect(messages.some((m) => m.fatal)).toBe(false);
      expect(messages).toHaveLength(0);
    });

    it('fires when the flag is a quoted-literal concatenation (e.g. `rm "-rf" build`)', () => {
      // A fully-quoted literal is still statically known text — quoting
      // alone must not hide a real `-rf` flag from the rule.
      const messages = verifyWithExampleConfig(sh`rm "-rf" build\n`);

      expect(messages.some((m) => m.fatal)).toBe(false);
      expect(messages).toHaveLength(1);
    });
  });

  describe('"--" end-of-options handling (POSIX Utility Syntax Guidelines, guideline 10)', () => {
    it('does not fire on `rm -- -rf` (the `-rf` after `--` is an operand, not a flag)', () => {
      const messages = verifyWithExampleConfig(sh`rm -- -rf\n`);

      expect(messages.some((m) => m.fatal)).toBe(false);
      expect(messages).toHaveLength(0);
    });

    it('does not fire on `rm build -- -rf` (same rule, with an operand before `--` too)', () => {
      const messages = verifyWithExampleConfig(sh`rm build -- -rf\n`);

      expect(messages.some((m) => m.fatal)).toBe(false);
      expect(messages).toHaveLength(0);
    });

    it('still fires when the real `-rf` flag precedes `--`', () => {
      const messages = verifyWithExampleConfig(sh`rm -rf -- build\n`);

      expect(messages.some((m) => m.fatal)).toBe(false);
      expect(messages).toHaveLength(1);
    });
  });
});

describe('the every-command example (step 5)', () => {
  /** Runs the shipped step-5 rule, registered the way step 3 registers a rule. */
  function verifyEveryCommand(code: string, dialect = 'bash'): LinterNS.LintMessage[] {
    const linter = new Linter();
    return linter.verify(
      code,
      [
        {
          files: ['**/*.sh'],
          plugins: {
            sh: shPlugin,
            'my-rules': { rules: { 'no-curl-in-functions': noCurlInFunctionsModule.default } },
          },
          language: 'sh/sh',
          languageOptions: { dialect },
          rules: { 'my-rules/no-curl-in-functions': 'error' },
        },
      ],
      { filename: 'test.sh' },
    );
  }

  it("the tutorial's third mjs fence is byte-for-byte identical to docs/examples/no-curl-in-functions-rule.mjs", () => {
    expect(readMjsFences()[2]?.trimEnd()).toBe(canonicalEveryCommandSource);
  });

  it('reports the wrapped curl inside a function, not the top-level one, as step 5 states', () => {
    const fixture = sh`fetch() {
  sudo /usr/bin/curl -fsSL "$1"
}
curl -fsSL https://example.com
`;
    expect(tutorialMarkdown).toContain(`\`\`\`sh\n${fixture}\`\`\``);

    const messages = verifyEveryCommand(fixture);

    expect(messages.some((m) => m.fatal)).toBe(false);
    expect(messages).toHaveLength(1);
    expect(messages[0]?.message).toBe(
      'Function `fetch` runs `curl`; fetch data before calling it.',
    );
    expect(messages[0]).toMatchObject({ line: 2, column: 8, endColumn: 21 });
  });

  it('names the innermost function and finds curl inside a command substitution', () => {
    const messages = verifyEveryCommand(sh`outer() {
  inner() { echo "$(curl -s x)"; }
}
`);

    expect(messages.some((m) => m.fatal)).toBe(false);
    expect(messages.map((m) => m.message)).toEqual([
      'Function `inner` runs `curl`; fetch data before calling it.',
    ]);
  });

  it.each([
    ['zsh', 'f() { command curl; }', 15, 19],
    ['bash', 'f() { "$dir"/curl; }', 7, 18],
  ])('matches curl in %s in %s', (dialect, code, column, endColumn) => {
    expect(verifyEveryCommand(code, dialect)).toMatchObject([
      { ruleId: 'my-rules/no-curl-in-functions', column, endColumn },
    ]);
  });

  it.each(['bash', 'sh', 'sudo bash'])('does not reinterpret curl embedded in %s', (shell) => {
    expect(verifyEveryCommand(`f() { ${shell} -c "curl x"; }`)).toEqual([]);
  });

  it('does not report a dynamic command word that might be curl', () => {
    const messages = verifyEveryCommand(sh`f() { "$tool" -s x; }
`);

    expect(messages).toEqual([]);
  });
});

describe('the report-on-an-operator example (step 6)', () => {
  /** Runs the shipped step-6 rule, registered the way step 3 registers a rule. */
  function verifyOperatorRule(code: string): LinterNS.LintMessage[] {
    const linter = new Linter();
    return linter.verify(
      code,
      [
        {
          files: ['**/*.sh'],
          plugins: {
            sh: shPlugin,
            'my-rules': { rules: { 'no-and-or-as-if': noAndOrAsIfModule.default } },
          },
          language: 'sh/sh',
          rules: { 'my-rules/no-and-or-as-if': 'error' },
        },
      ],
      { filename: 'test.sh' },
    );
  }

  it("the tutorial's fourth mjs fence is byte-for-byte identical to docs/examples/no-and-or-as-if-rule.mjs", () => {
    expect(readMjsFences()[3]?.trimEnd()).toBe(canonicalOperatorSource);
  });

  it('reports exactly the `&&` of `A && B || C`, as step 6 states', () => {
    const fixture = sh`[ -f "$f" ] && rm "$f" || echo missing
`;
    expect(tutorialMarkdown).toContain(`\`\`\`sh\n${fixture}\`\`\``);

    const messages = verifyOperatorRule(fixture);

    expect(messages.some((m) => m.fatal)).toBe(false);
    expect(messages).toHaveLength(1);
    // `[ -f "$f" ] ` is 12 characters, so `&&` spans columns 13–14 and the
    // exclusive end is column 15.
    expect(messages[0]).toMatchObject({ line: 1, column: 13, endLine: 1, endColumn: 15 });
  });

  it('places the report on the `&&` after multibyte text', () => {
    // `echo 🎉 ` is 8 UTF-16 units (🎉 is a surrogate pair) but 10 UTF-8
    // bytes: a byte column would land two columns too far right.
    const messages = verifyOperatorRule(sh`echo 🎉 && echo 中文 || echo no
`);

    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ line: 1, column: 9, endLine: 1, endColumn: 11 });
  });

  it('does not report a plain `A && B`, `A || B`, or `A || B && C`', () => {
    expect(
      verifyOperatorRule(sh`a && b
c || d
e || f && g
`),
    ).toEqual([]);
  });
});

describe('the printed-fix example (step 8)', () => {
  /** A flat config that registers `rule` as `my-rules/<name>`, the way step 3 registers a rule. */
  function configFor(name: string, rule: Rule.RuleModule): LinterNS.Config[] {
    return [
      {
        files: ['**/*.sh'],
        plugins: { sh: shPlugin, 'my-rules': { rules: { [name]: rule } } },
        language: 'sh/sh',
        rules: { [`my-rules/${name}`]: 'error' },
      },
    ];
  }

  const config = configFor('no-backticks', noBackticksModule.default);

  /** The body of the tutorial's ```sh fence that immediately follows `marker`. */
  function shFenceAfter(marker: string): string {
    const at = tutorialMarkdown.indexOf(marker);
    expect(at).toBeGreaterThan(-1);
    const fence = /```sh\n([\s\S]*?)```/.exec(tutorialMarkdown.slice(at));
    return fence?.[1] ?? '';
  }

  it("the tutorial's fifth mjs fence is byte-for-byte identical to docs/examples/no-backticks-rule.mjs", () => {
    expect(readMjsFences()[4]?.trimEnd()).toBe(canonicalPrintedFixSource);
  });

  it('reports both substitutions and fixes the file to exactly what step 8 shows', () => {
    // Plain strings: `String.raw` would keep the backslashes that escape the backticks.
    const fixture = 'now=`date +%s`\necho "uid: `id -u` 🎉"\n';
    const expected = 'now=$(date +%s)\necho "uid: $(id -u) 🎉"\n';
    expect(shFenceAfter('Register it the same way as the rule in step 3. For\n\n```sh\nnow=')).toBe(
      fixture,
    );
    expect(shFenceAfter('`eslint --fix` rewrites the file to')).toBe(expected);

    const linter = new Linter();
    const messages = linter.verify(fixture, config, { filename: 'test.sh' });
    expect(messages.map((m) => [m.line, m.column, m.message])).toEqual([
      [1, 5, 'Use `$(…)` instead of backticks for command substitution.'],
      // `echo "uid: ` is 11 characters, so the substitution starts at column 12.
      [2, 12, 'Use `$(…)` instead of backticks for command substitution.'],
    ]);
    const fixed = linter.verifyAndFix(fixture, config, { filename: 'test.sh' });
    expect(fixed).toEqual({ fixed: true, messages: [], output: expected });
  });

  it('fixes nested backticks without hand-written re-escaping', () => {
    // The inner substitution is written `\`date\`` inside the outer backticks.
    const fixed = new Linter().verifyAndFix('echo `echo \\`date\\``\n', config, {
      filename: 'test.sh',
    });
    expect(fixed).toEqual({ fixed: true, messages: [], output: 'echo $(echo $(date))\n' });
  });

  it('does not report `$(…)` substitution', () => {
    expect(
      new Linter().verify(
        sh`echo "$(date)"
`,
        config,
        { filename: 'test.sh' },
      ),
    ).toEqual([]);
  });

  it("step 8's nested-if example is the real output of replacing a nested Stmt", () => {
    const source = 'f() {\n  if true; then\n    echo old\n  fi\n}\n';
    const rule = {
      meta: { type: 'suggestion', fixable: 'code', schema: [] },
      create(context: { sourceCode: ShellSourceCode; report(d: unknown): void }) {
        return {
          Stmt(node: ShellNodeOf<'Stmt'>) {
            const { sourceCode } = context;
            if (sourceCode.getSyntax(node)?.Type !== 'Stmt' || node.cmd === undefined) {
              return;
            }
            if (node.cmd.type !== 'IfClause') {
              return;
            }
            const copy = sourceCode.getEditableSyntax(node);
            const edits: string[] = [];
            syntax.walk(copy, (current) => {
              if (current?.Type === 'Lit' && current.Value === 'old') {
                current.Value = 'new';
                edits.push(current.Value);
              }
              return true;
            });
            if (edits.length > 0) {
              const { range, text } = sourceCode.getPrintedReplacement(node, copy);
              context.report({
                node,
                message: 'rewrite',
                fix: (fixer: Rule.RuleFixer) => fixer.replaceTextRange(range, text),
              });
            }
          },
        };
      },
    } as unknown as Rule.RuleModule;
    const fixed = new Linter().verifyAndFix(source, configFor('nested-if', rule), {
      filename: 'test.sh',
    });
    expect(fixed.output).toBe(shFenceAfter('formatting of its lines:'));
  });

  it("step 8's import lines name exports of sh-ast", () => {
    expect(tutorialMarkdown).toContain(
      "import { printSync } from 'sh-ast';\n" + "import type { Node, PrintOptions } from 'sh-ast';",
    );
    expect(syntax).toHaveProperty('printSync', expect.any(Function));
    expect(canonicalPrintedFixSource).toContain("@import { PrintOptions } from 'sh-ast'");
  });
});

/** A flat config that registers `rule` as `my-rules/<name>`, the way step 3 registers a rule. */
function registered(name: string, rule: Rule.RuleModule, ruleEntry: unknown = 'error') {
  return [
    {
      files: ['**/*.sh'],
      plugins: { sh: shPlugin, 'my-rules': { rules: { [name]: rule } } },
      language: 'sh/sh',
      rules: { [`my-rules/${name}`]: ruleEntry },
    },
  ] as LinterNS.Config[];
}

/** The body of the tutorial's ```<lang> fence that follows `marker`. */
function fenceAfter(marker: string, lang = 'sh'): string {
  const at = tutorialMarkdown.indexOf(marker);
  expect(at).toBeGreaterThan(-1);
  const fence = new RegExp(`\`\`\`${lang}\n([\\s\\S]*?)\`\`\``).exec(tutorialMarkdown.slice(at));
  return fence?.[1] ?? '';
}

describe('every example is a defineShellRule rule (step 2)', () => {
  const examples: [string, unknown][] = [
    ['no-rm-rf-rule.mjs', noRmRfModule.default],
    ['no-curl-in-functions-rule.mjs', noCurlInFunctionsModule.default],
    ['no-and-or-as-if-rule.mjs', noAndOrAsIfModule.default],
    ['no-backticks-rule.mjs', noBackticksModule.default],
    ['no-function-keyword-rule.mjs', noFunctionKeywordModule.default],
    ['no-listed-commands-rule.ts', noListedCommandsModule.default],
  ];

  it.each(examples)('%s declares meta.languages: ["sh/sh"]', (_file, rule) => {
    expect((rule as { meta: { languages: unknown } }).meta.languages).toEqual(['sh/sh']);
  });

  it.each(examples)('%s imports defineShellRule from the package entry point', (file) => {
    expect(readFileSync(join(examplesDir, file), 'utf8')).toMatch(
      /^import \{ defineShellRule \} from '@eslint-sh\/eslint-plugin';$/mu,
    );
  });

  it('makes ESLint refuse the step-3 wiring when its entry has no language key, as step 2 says', () => {
    const [entry] = configModule.default;
    const { language: _language, ...withoutLanguage } = entry;
    expect(tutorialMarkdown).toContain('The following rules do not support the language "js/js"');
    expect(() =>
      new Linter().verify('rm -rf build\n', [withoutLanguage], { filename: 'test.sh' }),
    ).toThrow('The following rules do not support the language "js/js"');
  });
});

describe('the position-based text edit example (step 9)', () => {
  const fixture =
    'function greet {\n    # Say hello.\n    printf \'%s\\n\' \\\n        "hello, $1"   # to stdout\n}\n';
  const textEdited =
    'greet() {\n    # Say hello.\n    printf \'%s\\n\' \\\n        "hello, $1"   # to stdout\n}\n';
  const printed =
    'greet() {\n    # Say hello.\n    printf \'%s\\n\' \\\n        "hello, $1" # to stdout\n}\n';

  /** The printed-fix version step 9 compares against, built as the step describes it. */
  function printedFixRule(options?: { Indent: number }): Rule.RuleModule {
    return defineShellRule({
      meta: { type: 'suggestion', fixable: 'code', schema: [], messages: { useParens: 'x' } },
      create(context) {
        const { sourceCode } = context;
        return {
          FuncDecl(node) {
            const copy = sourceCode.getEditableSyntax(node);
            if (copy.Type !== 'FuncDecl') return;
            copy.RsrvWord = false;
            copy.Parens = true;
            const { range, text } = sourceCode.getPrintedReplacement(node, copy, options);
            context.report({
              node,
              messageId: 'useParens',
              fix: (fixer) => fixer.replaceTextRange(range, text),
            });
          },
        };
      },
    }) as unknown as Rule.RuleModule;
  }

  const config = registered('no-function-keyword', noFunctionKeywordModule.default);

  it("the tutorial's sixth mjs fence is byte-for-byte identical to docs/examples/no-function-keyword-rule.mjs", () => {
    expect(readMjsFences()[5]?.trimEnd()).toBe(canonicalTextEditSource);
  });

  it('reports the keyword form and fixes only its first line, exactly as step 9 shows', () => {
    expect(
      fenceAfter('Register it the same way as the rule in step 3. For\n\n```sh\nfunction'),
    ).toBe(fixture);
    expect(fenceAfter('`eslint --fix` changes only the first line:')).toBe(textEdited);

    const linter = new Linter();
    expect(
      linter.verify(fixture, config, { filename: 'test.sh' }).map((m) => [m.line, m.message]),
    ).toEqual([[1, 'Declare `greet` as `greet() { … }`, without the `function` keyword.']]);
    expect(linter.verifyAndFix(fixture, config, { filename: 'test.sh' })).toEqual({
      fixed: true,
      messages: [],
      output: textEdited,
    });
  });

  it('the printed-fix comparison is the real output of printing the edited function', () => {
    expect(fenceAfter('even with `Indent` matching the source')).toBe(printed);

    const fixed = new Linter().verifyAndFix(
      fixture,
      registered('printed', printedFixRule({ Indent: 4 })),
      { filename: 'test.sh' },
    );
    expect(fixed.output).toBe(printed);
  });

  it('with default print options, the printed fix also turns the indentation into tabs', () => {
    const fixed = new Linter().verifyAndFix(fixture, registered('printed', printedFixRule()), {
      filename: 'test.sh',
    });
    expect(fixed.output).toBe(
      'greet() {\n\t# Say hello.\n\tprintf \'%s\\n\' \\\n\t\t"hello, $1" # to stdout\n}\n',
    );
  });

  it('places the fix by string offset after multibyte text', () => {
    // `# café 🚀` is 9 UTF-16 code units but 12 UTF-8 bytes: byte offsets would
    // land the replacement three characters too far right.
    const source = '# café 🚀\nfunction grüß { echo "日本"; }\n';
    const linter = new Linter();
    const [message] = linter.verify(source, config, { filename: 'test.sh' });
    // `function grüß { echo "日本"; }` is 28 characters, so the exclusive end is column 29.
    expect(message).toMatchObject({ line: 2, column: 1, endLine: 2, endColumn: 29 });
    expect(linter.verifyAndFix(source, config, { filename: 'test.sh' }).output).toBe(
      '# café 🚀\ngrüß() { echo "日本"; }\n',
    );
  });

  it('leaves `name() {` and `function name() {` alone', () => {
    expect(
      new Linter().verify('a() { :; }\nfunction b() { :; }\n', config, { filename: 'test.sh' }),
    ).toEqual([]);
  });
});

describe('the TypeScript example (step 10)', () => {
  it("the tutorial's ts fence is byte-for-byte identical to docs/examples/no-listed-commands-rule.ts", () => {
    expect(fenceAfter('`docs/examples/no-listed-commands-rule.ts`:', 'ts').trimEnd()).toBe(
      canonicalTypeScriptSource,
    );
  });

  // Resolves `@eslint-sh/eslint-plugin` through the package's own `exports`,
  // i.e. the published declaration rollup, as a consumer's compiler would.
  it(
    'type-checks against the published declarations with no diagnostics',
    { timeout: 60_000 },
    () => {
      expect(typeFixtureDiagnostics('../../docs/examples/no-listed-commands-rule.ts')).toEqual([]);
    },
  );

  it('reports a listed command run through sudo, as step 10 says', () => {
    const ruleEntry = ['error', { commands: ['telnet'] }];
    expect(tutorialMarkdown).toContain(
      "`'my-rules/no-listed-commands': ['error', { commands: ['telnet'] }]`",
    );
    expect(tutorialMarkdown).toContain('`` `telnet` is not allowed in this project. ``');

    const messages = new Linter().verify(
      'sudo /usr/bin/telnet example.com\nssh example.com\n',
      registered('no-listed-commands', noListedCommandsModule.default, ruleEntry),
      { filename: 'test.sh' },
    );
    expect(messages.map((m) => [m.line, m.column, m.message])).toEqual([
      [1, 6, '`telnet` is not allowed in this project.'],
    ]);
  });

  it('keeps listing the interpreter when it runs a command string', () => {
    const messages = new Linter().verify(
      'sudo bash -c "echo x"\n',
      registered('no-listed-commands', noListedCommandsModule.default, [
        'error',
        { commands: ['bash'] },
      ]),
      { filename: 'test.sh' },
    );
    expect(messages.map((message) => message.message)).toEqual([
      '`bash` is not allowed in this project.',
    ]);
  });

  it('matches a listed basename with a dynamic directory', () => {
    const messages = new Linter().verify(
      '"$dir"/telnet example.com\n',
      registered('no-listed-commands', noListedCommandsModule.default, [
        'error',
        { commands: ['telnet'] },
      ]),
      { filename: 'test.sh' },
    );
    expect(messages).toMatchObject([{ messageId: 'listed', column: 1, endColumn: 14 }]);
  });

  it('matches a listed path against the full static command word', () => {
    const messages = new Linter().verify(
      '/opt/sample-tool\nenv "/opt/sample-tool"\n/other/sample-tool\nsample-tool\n"$dir"/sample-tool\n',
      registered('no-listed-commands', noListedCommandsModule.default, [
        'error',
        { commands: ['/opt/sample-tool'] },
      ]),
      { filename: 'test.sh' },
    );
    expect(messages.map(({ line, column, message }) => [line, column, message])).toEqual([
      [1, 1, '`/opt/sample-tool` is not allowed in this project.'],
      [2, 5, '`/opt/sample-tool` is not allowed in this project.'],
    ]);
  });

  it('reports nothing with no commands configured', () => {
    expect(
      new Linter().verify(
        'telnet example.com\n',
        registered('no-listed-commands', noListedCommandsModule.default),
        { filename: 'test.sh' },
      ),
    ).toEqual([]);
  });
});

describe('the RuleTester example (step 11)', () => {
  const testerSource = readFileSync(join(examplesDir, 'no-backticks-rule-tester.mjs'), 'utf8');

  /**
   * Runs `source` as an ES module from the examples directory, so its relative
   * imports resolve as they do for the shipped file, in a fresh Node process.
   */
  function runExample(source: string): { status: number | null; stderr: string } {
    const { status, stderr } = spawnSync(
      process.execPath,
      ['--input-type=module', '--eval', source],
      { cwd: examplesDir, encoding: 'utf8' },
    );
    return { status, stderr };
  }

  it("the tutorial's RuleTester fence is byte-for-byte identical to the shipped example", () => {
    expect(fenceAfter('## 11. Test your rule', 'mjs').trimEnd()).toBe(testerSource.trimEnd());
  });

  it('passes: valid, messageId, fixer output and suggestion cases all hold', () => {
    expect(runExample(testerSource)).toEqual({ status: 0, stderr: '' });
  });

  it('really fails when a fixer `output` is wrong', () => {
    // The fix writes `$(date +%s)`; claim a different file.
    const wrong = testerSource.replace("output: 'now=$(date +%s)\\n'", "output: 'now=date\\n'");
    expect(wrong).not.toBe(testerSource);
    const { status, stderr } = runExample(wrong);
    expect(status).toBe(1);
    expect(stderr).toContain('Output is incorrect');
  });

  it('really fails when a suggestion `output` is wrong', () => {
    const wrong = testerSource.replace("output: 'command -v ls\\n'", "output: 'which ls\\n'");
    expect(wrong).not.toBe(testerSource);
    const { status, stderr } = runExample(wrong);
    expect(status).toBe(1);
    expect(stderr).toContain(
      'Expected the applied suggestion fix to match the test suggestion output',
    );
  });

  it('fails the way step 11 says without `language: "sh/sh"`', () => {
    const without = testerSource.replace("  language: 'sh/sh',\n", '');
    expect(without).not.toBe(testerSource);
    const { status, stderr } = runExample(without);
    expect(status).toBe(1);
    expect(stderr).toContain('The following rules do not support the language "js/js"');
    expect(tutorialMarkdown).toContain('do not support the language "js/js":');
  });

  it('fails the way step 11 says without the plugin registered', () => {
    const without = testerSource.replace('  plugins: { sh },\n', '');
    expect(without).not.toBe(testerSource);
    const { status, stderr } = runExample(without);
    expect(status).toBe(1);
    expect(stderr).toContain('Key "language": Could not find "sh" in plugin "sh".');
    expect(tutorialMarkdown).toContain('Could not find "sh" in plugin "sh".');
  });
});
