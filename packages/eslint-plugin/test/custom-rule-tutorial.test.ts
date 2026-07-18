/**
 * Coverage for https://github.com/mike-north/eslint-sh/issues/37: a
 * complete, copy-paste-runnable custom-rule tutorial, bridging a cookbook
 * selector (`:command`, `docs/selectors.md`) to a firing
 * `{ meta, create(context) }` rule, exercised in CI so it cannot drift.
 *
 * Criterion → test mapping:
 *   - "a full rule module ... keyed on a cookbook selector ... plus the
 *     exact `eslint.config.mjs` wiring" -> `describe('tutorial code fences
 *     match the canonical source (no drift)')` (mechanical text-equality
 *     against `test/tutorial/no-rm-rf-rule.ts`, the single source of
 *     truth the tutorial's rule-module fence is copied from) plus
 *     `describe('the wiring shown in step 3 actually runs')` (the doc's
 *     `plugins`/`rules`/`language` shape, reproduced against a real
 *     `Linter`).
 *   - "the rule fires on a fixture script, and does not fire on a clean
 *     one" -> `describe('the rule fires exactly as the tutorial claims')`.
 *
 * @see ../docs/custom-rule-tutorial.md — the tutorial this suite backs
 * @see ./tutorial/no-rm-rf-rule.ts — the canonical rule module the doc quotes
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import noRmRf from './tutorial/no-rm-rf-rule.js';
import { verifyShell } from './helpers.js';

const sh = String.raw;

const testDir = dirname(fileURLToPath(import.meta.url));
const docsDir = join(testDir, '..', 'docs');

/**
 * Extracts the text between `// tutorial:start` / `// tutorial:end`
 * markers in the canonical rule-module source file, trimmed of leading and
 * trailing blank lines and the marker comments themselves.
 */
function readCanonicalRuleSource(): string {
  const raw = readFileSync(join(testDir, 'tutorial', 'no-rm-rf-rule.ts'), 'utf8');
  const startMarker = '// tutorial:start';
  const endMarker = '// tutorial:end';
  const start = raw.indexOf(startMarker);
  const end = raw.indexOf(endMarker);
  if (start === -1 || end === -1) {
    throw new Error('tutorial:start/tutorial:end markers not found in no-rm-rf-rule.ts');
  }
  return raw
    .slice(start + startMarker.length, end)
    .replace(/^\n+/, '')
    .replace(/\n+$/, '');
}

/**
 * Extracts the first ```ts fenced code block from the tutorial markdown.
 */
function readTutorialRuleFence(): string {
  const raw = readFileSync(join(docsDir, 'custom-rule-tutorial.md'), 'utf8');
  const match = /```ts\n([\s\S]*?)\n```/.exec(raw);
  if (!match?.[1]) {
    throw new Error('no ```ts fenced code block found in custom-rule-tutorial.md');
  }
  return match[1];
}

describe('tutorial code fences match the canonical source (no drift) — criterion 1', () => {
  it("the tutorial's rule-module fence is byte-for-byte identical to test/tutorial/no-rm-rf-rule.ts", () => {
    expect(readTutorialRuleFence()).toBe(readCanonicalRuleSource());
  });

  it('the tutorial links to the selector cookbook', () => {
    const raw = readFileSync(join(docsDir, 'custom-rule-tutorial.md'), 'utf8');
    expect(raw).toContain('./selectors.md');
  });

  it("the tutorial's eslint.config.mjs fence wires the sh plugin, the tutorial rule, and the shell files glob", () => {
    const raw = readFileSync(join(docsDir, 'custom-rule-tutorial.md'), 'utf8');
    const configFence = /```js\n([\s\S]*?)\n```/.exec(raw)?.[1];
    expect(configFence).toBeDefined();
    const config = configFence ?? '';

    // The `files` glob step 3 claims to target (`**/*.sh`, `**/*.bash`) —
    // the same glob `helpers.ts`'s `verifyShell` uses, so the "wiring shown
    // in step 3 actually runs" test below is exercising the real thing.
    expect(config).toMatch(/files:\s*\[\s*'\*\*\/\*\.sh',\s*'\*\*\/\*\.bash'\s*\]/);

    // `plugins.sh` — the `@eslint-sh/eslint-plugin` import bound to the
    // `sh` shorthand — is what makes `language: 'sh/sh'` resolvable at
    // all; losing this line silently breaks the whole config.
    expect(config).toMatch(/plugins:\s*\{[^}]*\bsh\b/);
    expect(config).toContain("language: 'sh/sh'");

    // `'my-rules'` must register the tutorial's own rule under the exact
    // key (`no-rm-rf`) bound to the exact import (`noRmRf`) the rule-module
    // fence exports as its default — not some other identifier.
    expect(config).toMatch(/'my-rules':\s*\{\s*rules:\s*\{\s*'no-rm-rf':\s*noRmRf\s*\}\s*\}/);

    // `rules['my-rules/no-rm-rf']` is what actually turns the rule on.
    expect(config).toContain("'my-rules/no-rm-rf': 'error'");

    // The import binds the identifier the rule-registration line above
    // depends on.
    expect(config).toMatch(/import\s+noRmRf\s+from\s+'\.\/rules\/no-rm-rf\.js'/);
  });
});

describe('the wiring shown in step 3 actually runs — criterion 1', () => {
  it('registers the tutorial rule under the exact plugins/rules shape the doc shows', () => {
    // Mirrors docs/custom-rule-tutorial.md step 3's flat-config wiring:
    // `plugins: { sh, 'my-rules': { rules: { 'no-rm-rf': noRmRf } } }`,
    // `language: 'sh/sh'`, `rules: { 'my-rules/no-rm-rf': 'error' }`.
    const messages = verifyShell(sh`rm -rf "$BUILD_DIR"\n`, {
      plugins: { 'my-rules': { rules: { 'no-rm-rf': noRmRf } } },
      rules: { 'my-rules/no-rm-rf': 'error' },
    });

    expect(messages.some((m) => m.fatal)).toBe(false);
    expect(messages).toHaveLength(1);
  });
});

describe('the rule fires exactly as the tutorial claims — criterion 2', () => {
  function verifyWithTutorialRule(code: string) {
    return verifyShell(code, {
      plugins: { 'my-rules': { rules: { 'no-rm-rf': noRmRf } } },
      rules: { 'my-rules/no-rm-rf': 'error' },
    });
  }

  it('fires on `rm -rf <path>`, reporting the documented message at a real location', () => {
    const fixture = sh`rm -rf "$BUILD_DIR"\n`;

    const messages = verifyWithTutorialRule(fixture);

    expect(messages.some((m) => m.fatal)).toBe(false);
    expect(messages).toHaveLength(1);
    expect(messages[0]?.message).toBe(
      'Avoid `rm -rf`; it silently deletes data with no confirmation. Prefer a scoped, reviewed removal.',
    );
    expect(messages[0]?.line).toBe(1);
    expect(messages[0]?.column).toBe(1);
  });

  it('fires on the combined-flag spelling `rm -fr <path>` too', () => {
    const messages = verifyWithTutorialRule(sh`rm -fr build\n`);

    expect(messages.some((m) => m.fatal)).toBe(false);
    expect(messages).toHaveLength(1);
  });

  it('does not fire on a clean script with no `rm -rf`/`rm -fr` invocation', () => {
    const fixture = sh`echo "building..."
mkdir -p "$BUILD_DIR"
rm "$BUILD_DIR/stale.log"
`;

    const messages = verifyWithTutorialRule(fixture);

    expect(messages.some((m) => m.fatal)).toBe(false);
    expect(messages).toHaveLength(0);
  });

  it('does not fire on an unrelated command that merely mentions "rf" or "rm" in an argument', () => {
    const fixture = sh`echo rm-rf-is-not-a-flag\n`;

    const messages = verifyWithTutorialRule(fixture);

    expect(messages.some((m) => m.fatal)).toBe(false);
    expect(messages).toHaveLength(0);
  });
});
