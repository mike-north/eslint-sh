/**
 * Both presets, end to end through the `ESLint` class on real files
 * (https://github.com/mike-north/eslint-sh/issues/101, criterion 5).
 *
 * A temporary project holds two script directories. `hygiene/` is linted
 * under `sh.configs.recommended` and `agent/` under
 * `sh.configs['agent-authored']`, each extended from a user entry that
 * carries the `files` globs, which is the files-less shape the presets ship
 * in. `ESLint#lintFiles` discovers the files on disk, computes each file's
 * config and lints it, so this covers file matching and config resolution as
 * a user's `npx eslint .` would, not just `Linter#verify`.
 *
 * Expected findings are derived by hand from each rule's docs page:
 * `require-strict-mode` reports at 1:1, `no-secret-flags` spans the flag
 * word, `no-dynamic-invocation` reports the whole command, and
 * `quote-expansions` reports the unquoted expansion itself.
 *
 * @see https://eslint.org/docs/latest/integrate/nodejs-api#eslint-class
 * @see ../docs/rules/require-strict-mode.md
 * @see ../docs/rules/no-secret-flags.md
 * @see ../docs/rules/no-dynamic-invocation.md
 * @see ../docs/rules/quote-expansions.md
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ESLint } from 'eslint';
import { defineConfig } from 'eslint/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import shPlugin from '../src/index.js';

const sh = String.raw;

/** Clean under both presets: env shebang, full strict mode, static commands only. */
const CLEAN = sh`#!/usr/bin/env bash
set -euo pipefail
echo ok
`;

/** Lacks strict mode: `require-strict-mode` reports. */
const NO_STRICT_MODE = sh`#!/usr/bin/env bash
echo ok
`;

/** Passes a literal password: `no-secret-flags` reports `--password=hunter2` (3:7–3:25). */
const SECRET_FLAG = sh`#!/usr/bin/env bash
set -euo pipefail
mysql --password=hunter2 -e 'select 1'
`;

/** Runs a command named only at run time: `no-dynamic-invocation` reports line 3. */
const DYNAMIC = sh`#!/usr/bin/env bash
set -euo pipefail
"$1" --version
`;

/** One lint finding, reduced to the fields this test asserts on. */
interface Finding {
  readonly ruleId: string | null;
  readonly severity: number;
  readonly line: number;
  readonly column: number;
}

/** Passes an unquoted parameter as an argument: `quote-expansions` reports `$1` (3:4). */
const UNQUOTED = sh`#!/usr/bin/env bash
set -euo pipefail
rm $1
`;

let projectDir: string;
let findingsByFile: Map<string, Finding[]>;

beforeAll(async () => {
  projectDir = mkdtempSync(join(tmpdir(), 'eslint-sh-presets-'));
  const files: Record<string, string> = {
    'hygiene/clean.sh': CLEAN,
    'hygiene/no-strict-mode.sh': NO_STRICT_MODE,
    'hygiene/secret-flag.sh': SECRET_FLAG,
    'hygiene/dynamic.sh': DYNAMIC,
    'hygiene/unquoted.sh': UNQUOTED,
    'agent/clean.sh': CLEAN,
    'agent/secret-flag.sh': SECRET_FLAG,
    'agent/dynamic.sh': DYNAMIC,
    'agent/unquoted.sh': UNQUOTED,
  };
  mkdirSync(join(projectDir, 'hygiene'));
  mkdirSync(join(projectDir, 'agent'));
  for (const [path, text] of Object.entries(files)) {
    writeFileSync(join(projectDir, path), text);
  }

  const eslint = new ESLint({
    cwd: projectDir,
    overrideConfigFile: true,
    overrideConfig: defineConfig([
      { files: ['hygiene/**/*.sh'], extends: [shPlugin.configs.recommended] },
      { files: ['agent/**/*.sh'], extends: [shPlugin.configs['agent-authored']] },
    ]),
  });
  const results = await eslint.lintFiles(['.']);
  findingsByFile = new Map(
    results.map((result) => [
      result.filePath.slice(projectDir.length + 1),
      result.messages.map(({ ruleId, severity, line, column }) => ({
        ruleId,
        severity,
        line,
        column,
      })),
    ]),
  );
});

afterAll(() => {
  rmSync(projectDir, { recursive: true, force: true });
});

describe('the presets end to end through the ESLint class (criterion 5)', () => {
  it('lints every script in both directories', () => {
    expect([...findingsByFile.keys()].sort()).toEqual([
      'agent/clean.sh',
      'agent/dynamic.sh',
      'agent/secret-flag.sh',
      'agent/unquoted.sh',
      'hygiene/clean.sh',
      'hygiene/dynamic.sh',
      'hygiene/no-strict-mode.sh',
      'hygiene/secret-flag.sh',
      'hygiene/unquoted.sh',
    ]);
  });

  describe('recommended', () => {
    it('a clean script has no findings', () => {
      expect(findingsByFile.get('hygiene/clean.sh')).toEqual([]);
    });

    it('a script without strict mode gets one require-strict-mode error', () => {
      expect(findingsByFile.get('hygiene/no-strict-mode.sh')).toEqual([
        { ruleId: 'sh/require-strict-mode', severity: 2, line: 1, column: 1 },
      ]);
    });

    it('a literal secret flag is a no-secret-flags warning', () => {
      expect(findingsByFile.get('hygiene/secret-flag.sh')).toEqual([
        { ruleId: 'sh/no-secret-flags', severity: 1, line: 3, column: 7 },
      ]);
    });

    it('a dynamic invocation is not reported (no-dynamic-invocation is agent-authored only)', () => {
      expect(findingsByFile.get('hygiene/dynamic.sh')).toEqual([]);
    });

    it('an unquoted expansion is a quote-expansions warning', () => {
      expect(findingsByFile.get('hygiene/unquoted.sh')).toEqual([
        { ruleId: 'sh/quote-expansions', severity: 1, line: 3, column: 4 },
      ]);
    });
  });

  describe('agent-authored', () => {
    it('a clean script has no findings', () => {
      expect(findingsByFile.get('agent/clean.sh')).toEqual([]);
    });

    it('a literal secret flag is a no-secret-flags error', () => {
      expect(findingsByFile.get('agent/secret-flag.sh')).toEqual([
        { ruleId: 'sh/no-secret-flags', severity: 2, line: 3, column: 7 },
      ]);
    });

    it('a dynamic invocation is a no-dynamic-invocation error', () => {
      expect(findingsByFile.get('agent/dynamic.sh')).toEqual([
        { ruleId: 'sh/no-dynamic-invocation', severity: 2, line: 3, column: 1 },
      ]);
    });

    it('an unquoted expansion is a quote-expansions error', () => {
      expect(findingsByFile.get('agent/unquoted.sh')).toEqual([
        { ruleId: 'sh/quote-expansions', severity: 2, line: 3, column: 4 },
      ]);
    });
  });
});
