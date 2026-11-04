/**
 * Per-script sidecar conventions on real files, and what `eslint --cache`
 * does with them (https://github.com/mike-north/eslint-sh/issues/204,
 * criteria 3 and 4).
 *
 * The conventions are the shipped documentation examples:
 *
 * - `docs/examples/sidecar-convention.mjs` resolves `deploy.sh`'s sidecar
 *   `deploy.commands` from the linted file's `physicalFilename` and reads it
 *   while linting;
 * - `docs/examples/sidecar-snapshot-convention.mjs` reads every sidecar when
 *   the config is built and keeps their text as a data property.
 *
 * The fixture tree `fixtures/declaration-sources/` is hand-written: three
 * scripts with their own sidecars (one under a multibyte directory, its
 * sidecar CRLF) and one with none. Each test copies it to a fresh temporary
 * directory and lints it with ESLint's `ESLint` class, the engine behind the
 * CLI, with `cwd` at the copy's root, so report paths are relative to it.
 *
 * The cache tests state what the docs claim: ESLint's cache does not see a
 * sidecar a convention reads while linting, and does see sidecar text kept as
 * data on the bound convention, because the cache key hashes the config,
 * `settings` included. A call counter on the convention shows whether ESLint
 * linted a file or reused its cached result.
 *
 * @see https://eslint.org/docs/latest/use/command-line-interface#caching
 */
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import type { Linter as LinterNS } from 'eslint';
import { afterEach, describe, expect, it } from 'vitest';
import shPlugin from '../src/index.js';
import type { DeclarationConvention } from '../src/index.js';

const testDir = dirname(fileURLToPath(import.meta.url));
const fixtureRoot = join(testDir, 'fixtures', 'declaration-sources');

// The shipped examples are plain `.mjs` with no type declarations; asserting
// their shapes here is a deliberate, one-time trust boundary.
const sidecarCommands = (
  (await import('../docs/examples/sidecar-convention.mjs')) as { default: DeclarationConvention }
).default;
const { sidecarSnapshot } = (await import('../docs/examples/sidecar-snapshot-convention.mjs')) as {
  sidecarSnapshot: (root: string) => DeclarationConvention & { sidecars: Record<string, string> };
};

/** Temporary copies made by a test, removed after it. */
const copies: string[] = [];
afterEach(() => {
  for (const copy of copies.splice(0)) rmSync(copy, { recursive: true, force: true });
});

/** A fresh, writable copy of the fixture tree; returns its root. */
function copyFixtures(): string {
  const root = mkdtempSync(join(tmpdir(), 'eslint-sh-sidecar-'));
  copies.push(root);
  cpSync(fixtureRoot, root, { recursive: true });
  return root;
}

/**
 * `convention` with a counter on `declaredCommands`. The counter is a
 * closure, so it is not part of the config ESLint's cache hashes; every other
 * property (the snapshot's `sidecars`) is copied as is.
 */
function counted(convention: DeclarationConvention): {
  convention: DeclarationConvention;
  calls: () => number;
} {
  let calls = 0;
  return {
    convention: {
      ...convention,
      declaredCommands(sourceCode, file) {
        calls += 1;
        return convention.declaredCommands(sourceCode, file);
      },
    },
    calls: () => calls,
  };
}

/** One summarized message: the fields a reader of a report sees. */
interface Seen {
  readonly ruleId: string | null;
  readonly message: string;
  readonly line: number;
  readonly column: number;
  readonly endLine: number | undefined;
}

/**
 * Lints every `*.sh` under `root` with both consuming rules and `convention`
 * bound, the way `eslint` run in `root` would, and returns each file's
 * messages keyed by its path relative to `root`.
 */
async function lintTree(
  root: string,
  convention: DeclarationConvention,
  cache: boolean,
  cacheLocation: string | null = join(root, '.eslintcache'),
): Promise<Record<string, Seen[]>> {
  const config: LinterNS.Config[] = [
    {
      files: ['**/*.sh'],
      plugins: { sh: shPlugin },
      language: 'sh/sh',
      settings: { sh: { declarationConvention: convention } },
      rules: { 'sh/no-undeclared-commands': 'error', 'sh/no-unused-declarations': 'error' },
    },
  ];
  const eslint = new ESLint({
    cwd: root,
    overrideConfigFile: true,
    overrideConfig: config,
    cache,
    // `null`: no cache location given, as with a plain `eslint` run.
    ...(cacheLocation === null ? {} : { cacheLocation }),
  });
  const results = await eslint.lintFiles(['**/*.sh']);
  return Object.fromEntries(
    results.map((result) => [
      relative(root, result.filePath),
      result.messages.map(({ ruleId, message, line, column, endLine }) => ({
        ruleId,
        message,
        line,
        column,
        endLine,
      })),
    ]),
  );
}

/** The `sh/no-unused-declarations` report for a sidecar declaration at `source`. */
function unusedInSidecar(command: string, source: string): Seen {
  return {
    ruleId: 'sh/no-unused-declarations',
    message: `'${command}' is declared in ${source} but this script never uses it. Remove it there so the script's stated dependencies match what it runs.`,
    line: 1,
    column: 1,
    endLine: undefined,
  };
}

/** What the untouched fixture tree reports, under either convention. */
const fixtureFindings: Record<string, Seen[]> = {
  // `deploy.commands` line 3 declares git; deploy.sh runs only curl and tar.
  'scripts/deploy.sh': [unusedInSidecar('git', 'scripts/deploy.commands:3')],
  // `backup.commands` declares exactly rsync. Deploy's names do not leak into it.
  'scripts/backup/backup.sh': [],
  // `ツール.commands` is CRLF; line 2 declares sed, which the script never runs.
  'scripts/日本/ツール.sh': [unusedInSidecar('sed', 'scripts/日本/ツール.commands:2')],
  // No sidecar: the script declares nothing, so its command is undeclared.
  'scripts/orphan.sh': [
    {
      ruleId: 'sh/no-undeclared-commands',
      message:
        "'ls' is used but not declared. Declare it with the project's declaration convention so the script's dependencies are stated up front.",
      line: 2,
      column: 1,
      endLine: 2,
    },
  ],
};

/** `deploy.commands` with its stale `git` line removed. */
const deployWithoutGit = '# deploy.sh needs these\ncurl\ntar\n';

describe('a per-script sidecar, resolved from the linted file (criterion 3)', () => {
  it('each script is checked against its own sidecar, named relative to cwd', async () => {
    expect(await lintTree(copyFixtures(), sidecarCommands, false)).toEqual(fixtureFindings);
  }, 30_000);

  it('the config-time snapshot reports the same findings', async () => {
    const root = copyFixtures();
    expect(await lintTree(root, sidecarSnapshot(root), false)).toEqual(fixtureFindings);
  }, 30_000);

  it('the snapshot keeps every sidecar as plain data, keyed by its path under the root', () => {
    const root = copyFixtures();
    expect(sidecarSnapshot(root).sidecars).toEqual({
      [join('scripts', 'backup', 'backup.commands')]: 'rsync\n',
      [join('scripts', 'deploy.commands')]: '# deploy.sh needs these\ncurl\ngit\ntar\n',
      [join('scripts', '日本', 'ツール.commands')]: 'jq\r\nsed\r\n',
    });
  });
});

describe('eslint --cache and sidecar changes (criterion 4)', () => {
  it('a sidecar read while linting is invisible to the cache: the stale result is reused', async () => {
    const root = copyFixtures();
    const first = counted(sidecarCommands);
    expect(await lintTree(root, first.convention, true)).toEqual(fixtureFindings);
    // Two consuming rules, four scripts.
    expect(first.calls()).toBe(8);

    writeFileSync(join(root, 'scripts', 'deploy.commands'), deployWithoutGit);

    const cached = counted(sidecarCommands);
    expect(await lintTree(root, cached.convention, true)).toEqual(fixtureFindings);
    expect(cached.calls()).toBe(0);

    // Without the cache the edit is seen: deploy.sh is clean.
    const uncached = counted(sidecarCommands);
    expect(await lintTree(root, uncached.convention, false)).toEqual({
      ...fixtureFindings,
      'scripts/deploy.sh': [],
    });
    expect(uncached.calls()).toBe(8);
  }, 30_000);

  it('a run without --cache does not clear a cache kept at another --cache-location', async () => {
    const root = copyFixtures();
    const custom = join(root, 'build', 'lint-cache');
    expect(await lintTree(root, sidecarCommands, true, custom)).toEqual(fixtureFindings);

    writeFileSync(join(root, 'scripts', 'deploy.commands'), deployWithoutGit);

    // Like `eslint` with no cache flags: correct, and it deletes only the default `.eslintcache`.
    expect(await lintTree(root, sidecarCommands, false, null)).toEqual({
      ...fixtureFindings,
      'scripts/deploy.sh': [],
    });
    // The next `eslint --cache --cache-location build/lint-cache` run is stale again.
    const stale = counted(sidecarCommands);
    expect(await lintTree(root, stale.convention, true, custom)).toEqual(fixtureFindings);
    expect(stale.calls()).toBe(0);

    // Deleting that cache file is what makes the edit visible.
    rmSync(custom);
    expect(await lintTree(root, sidecarCommands, true, custom)).toEqual({
      ...fixtureFindings,
      'scripts/deploy.sh': [],
    });
  }, 30_000);

  it('a sidecar kept as data on the convention is part of the cache key', async () => {
    const root = copyFixtures();
    const first = counted(sidecarSnapshot(root));
    expect(await lintTree(root, first.convention, true)).toEqual(fixtureFindings);
    expect(first.calls()).toBe(8);

    // Nothing changed: every result comes from the cache.
    const unchanged = counted(sidecarSnapshot(root));
    expect(await lintTree(root, unchanged.convention, true)).toEqual(fixtureFindings);
    expect(unchanged.calls()).toBe(0);

    writeFileSync(join(root, 'scripts', 'deploy.commands'), deployWithoutGit);

    // The next run builds its config again, so the snapshot holds the new text and the
    // config hash changes: every file is linted again, and deploy.sh is clean.
    const changed = counted(sidecarSnapshot(root));
    expect(await lintTree(root, changed.convention, true)).toEqual({
      ...fixtureFindings,
      'scripts/deploy.sh': [],
    });
    expect(changed.calls()).toBe(8);
  }, 30_000);
});
