/**
 * Coverage for https://github.com/mike-north/eslint-sh/issues/37: a
 * complete, copy-paste-runnable custom-rule tutorial, bridging a cookbook
 * selector (`:command`, `docs/selectors.md`) to a firing
 * `{ meta, create(context) }` rule, exercised in CI so it cannot drift.
 *
 * Every assertion below imports and runs the *real*, shipped example files
 * (`docs/examples/no-rm-rf-rule.mjs`, `docs/examples/eslint.config.mjs`) —
 * not a reconstruction of their shape — through a real `eslint` `Linter`,
 * so "copy-paste this tutorial" is genuinely tested end to end.
 *
 * Criterion → test mapping:
 *   - "a full rule module ... keyed on a cookbook selector ... plus the
 *     exact `eslint.config.mjs` wiring" -> `describe('tutorial code fences
 *     match the shipped example files (no drift)')` (mechanical
 *     text-equality between the doc's fences and `docs/examples/*`) plus
 *     `describe('the shipped example config actually runs')` (the real
 *     `docs/examples/eslint.config.mjs` default export, run through a real
 *     `Linter`).
 *   - "the rule fires on a fixture script, and does not fire on a clean
 *     one" -> `describe('the rule fires exactly as the tutorial claims')`.
 *   - Issue #108: the "every command in the file" example
 *     (`docs/examples/no-curl-in-functions-rule.mjs`), built on
 *     `ShellSourceCode#getCommandSites`, matches its fence and reports what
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
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Linter } from 'eslint';
import type { Linter as LinterNS, Rule } from 'eslint';
import shPlugin from '../src/index.js';
import type { ShellNode, ShellSourceCode } from '../src/index.js';
import * as syntax from '../src/syntax/index.js';
import { describe, expect, it } from 'vitest';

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

  it("the rule module's doc comment states resolveWord's real dynamic-word result, not `null` (issue #113)", () => {
    // `resolveWord` returns `{ static: false, reason }` for a dynamic word
    // (sh-ast/analyze `WordResolution`); it never returns `null`.
    expect(canonicalRuleSource).toContain('resolves to `{ static: false, reason }`');
    expect(canonicalRuleSource).not.toContain('resolves to `null`');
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
  function verifyEveryCommand(code: string): LinterNS.LintMessage[] {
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
  sudo curl -fsSL "$1"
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
    // The report sits on the `sudo curl …` CallExpr: line 2, after two spaces.
    expect(messages[0]?.line).toBe(2);
    expect(messages[0]?.column).toBe(3);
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
          Stmt(node: ShellNode) {
            const { sourceCode } = context;
            if (sourceCode.getSyntax(node)?.Type !== 'Stmt' || node.cmd === undefined) {
              return;
            }
            if ((node.cmd as ShellNode).type !== 'IfClause') {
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

  it("step 8's import lines name exports of @eslint-sh/eslint-plugin/syntax", () => {
    expect(tutorialMarkdown).toContain(
      "import { printSync } from '@eslint-sh/eslint-plugin/syntax';\n" +
        "import type { Node, PrintOptions } from '@eslint-sh/eslint-plugin/syntax';",
    );
    expect(syntax).toHaveProperty('printSync', expect.any(Function));
    expect(canonicalPrintedFixSource).toContain(
      "@import { PrintOptions } from '@eslint-sh/eslint-plugin/syntax'",
    );
  });
});
