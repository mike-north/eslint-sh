/**
 * Regex syntax belongs to the rule's compiler, whose Unicode flags determine
 * what is valid. Config resolution, including --print-config, checks option
 * shapes without compiling sources; the first lint must either use the
 * configured source correctly or identify the rule, option and bad source.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ESLint } from 'eslint';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import sh from '../src/index.js';

/** Hand-written outcomes distinguish Unicode matching from legacy escape parsing. */
const cases = [
  {
    name: 'no-secret-flags',
    option: 'patterns[0]',
    options: (source: string) => ({ patterns: [source] }),
    // This custom source has no dash prefix: the full argument name is matched.
    code: 'cli TOKEN=abc token=abc TOKEN2=abc\n',
    expectedMessages: ['secretFlag', 'secretFlag'],
  },
  {
    name: 'no-secret-env-reads',
    option: 'patterns[0]',
    options: (source: string) => ({ patterns: [source] }),
    code: 'echo "$TOKEN" "$token" "$TOKEN2"\n',
    expectedMessages: ['secretEnvRead'],
  },
  {
    name: 'prefer-local',
    option: 'allowPattern',
    options: (source: string) => ({ allowPattern: source }),
    code: 'f(){ TOKEN=1; token=1; TOKEN2=1; }\n',
    expectedMessages: ['preferLocal', 'preferLocal'],
  },
] as const;

/** Braced escapes form an uppercase-letter range under u, but not without flags. */
const unicodeRange = String.raw`^[\u{41}-\u{5A}]+$`;

/** A real ESLint instance with only the rule under test enabled. */
function eslintFor(name: string, options: Record<string, unknown>): ESLint {
  return new ESLint({
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ['**/*.sh'],
        plugins: { sh },
        language: 'sh/sh',
        rules: { [`sh/${name}`]: ['error', options] },
      },
    ],
  });
}

describe('regex syntax is checked on first lint, never at config resolution', () => {
  for (const { name, option, options, code, expectedMessages } of cases) {
    for (const source of ['(', String.raw`\-`, 'a{,5}']) {
      it(`${name} resolves config containing ${JSON.stringify(source)} and rejects it on first lint`, async () => {
        const eslint = eslintFor(name, options(source));
        const config: unknown = await eslint.calculateConfigForFile('regex-probe.sh');
        // This serializes the same config resolution that --print-config uses.
        expect(JSON.stringify(config)).toContain(JSON.stringify(source));
        const firstLint = eslint.lintText('echo ok\n', { filePath: 'regex-probe.sh' });
        await expect(firstLint).rejects.toThrow(
          `sh/${name}: \`${option}\` must be a valid regular expression; got ${JSON.stringify(source)}.`,
        );
        await expect(firstLint).rejects.toThrow('Occurred while linting');
      });
    }

    it(`${name} resolves the Unicode range and uses it correctly on first lint`, async () => {
      const eslint = eslintFor(name, options(unicodeRange));
      expect(JSON.stringify(await eslint.calculateConfigForFile('regex-probe.sh'))).toContain(
        JSON.stringify(unicodeRange),
      );
      const results = await eslint.lintText(code, { filePath: 'regex-probe.sh' });
      const messages = results.flatMap(({ messages }) => messages);
      expect(messages.map(({ ruleId }) => ruleId)).toEqual(
        expectedMessages.map(() => `sh/${name}`),
      );
      expect(messages.map(({ messageId }) => messageId)).toEqual(expectedMessages);
    });
  }
});

describe('the actual CLI preserves first-lint regex validation', () => {
  let dir = '';
  const require = createRequire(import.meta.url);
  const cli = join(dirname(require.resolve('eslint/package.json')), 'bin/eslint.js');
  const pluginUrl = pathToFileURL(resolve(import.meta.dirname, '../dist/index.js')).href;

  beforeAll(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), 'eslint-sh-regex-timing-')));
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  for (const { name, option, options, code, expectedMessages } of cases) {
    for (const source of ['(', unicodeRange]) {
      it(`${name}: --print-config accepts ${JSON.stringify(source)} and lint has the documented outcome`, () => {
        const configPath = join(dir, 'eslint.config.mjs');
        const file = join(dir, 'probe.sh');
        writeFileSync(
          configPath,
          `import sh from ${JSON.stringify(pluginUrl)};\nexport default [{ files: ['**/*.sh'], plugins: { sh }, language: 'sh/sh', rules: { ${JSON.stringify(`sh/${name}`)}: ['error', ${JSON.stringify(options(source))}] } }];\n`,
        );
        writeFileSync(file, code);
        const printed = spawnSync(
          process.execPath,
          [cli, '--config', configPath, '--print-config', file],
          {
            cwd: dir,
            encoding: 'utf8',
            timeout: 30_000,
          },
        );
        expect(printed.status, printed.stderr).toBe(0);
        const config: unknown = JSON.parse(printed.stdout);
        expect(JSON.stringify(config)).toContain(JSON.stringify(source));

        const linted = spawnSync(
          process.execPath,
          [cli, '--config', configPath, '--format', 'json', file],
          {
            cwd: dir,
            encoding: 'utf8',
            timeout: 30_000,
          },
        );
        if (source === '(') {
          expect(linted.status).toBe(2);
          expect(linted.stderr).toContain(
            `sh/${name}: \`${option}\` must be a valid regular expression; got "(".`,
          );
          expect(linted.stderr).toContain('Occurred while linting');
        } else {
          expect(linted.status, linted.stderr).toBe(1);
          const results: unknown = JSON.parse(linted.stdout);
          expect(results).toMatchObject([
            {
              messages: expectedMessages.map((messageId) => ({ ruleId: `sh/${name}`, messageId })),
            },
          ]);
        }
      }, 30_000);
    }
  }
});

describe('published timing guidance', () => {
  for (const path of ['../docs/rules/README.md', '../../../.changeset/unicode-regex-options.md']) {
    it(`${path} says --print-config will not catch any regex syntax errors`, () => {
      const text = readFileSync(new URL(path, import.meta.url), 'utf8');
      expect(text).toContain('`--print-config` will not catch any regex syntax errors');
      expect(text).toContain('including `(`');
    });
  }
});
