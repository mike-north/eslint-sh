/**
 * Issue #200, criterion 3: the pack works when every workspace package arrives as a real tarball.
 *
 * Nothing here links the workspace. `beforeAll` runs `npm pack` on the plugin and on this pack,
 * installs both tarballs (plus `eslint`) into a fresh temporary project, compiles the pack's
 * sources there against the *packed* declarations under strict settings, and lints the fixtures
 * through that project's own ESLint CLI and a flat config that imports the installed pack. Every
 * expected line and column below is counted by hand from the fixture it names (one-based, in
 * UTF-16 code units, as ESLint reports them), and every expected message is written out literally.
 *
 * Criterion → test mapping:
 *   - criterion 1, `exec` hand-off rule: `require-exec-handoff` (reporting, clean, and shapes that
 *     are not a hand-off).
 *   - criterion 1, root rule with configuration: `no-root-commands` (defaults, then configured).
 *   - criterion 1, suggestion with a multibyte fixture: `the suggestion` .
 *   - criterion 2, sidecar convention through `settings.sh.declarationConvention` with
 *     `sh/no-undeclared-commands` and `sh/no-unused-declarations`: `the sidecar convention`.
 *   - criterion 3, packed tarballs and documented exports: `beforeAll` and `documented exports`.
 *
 * Issue #204, criterion 3: a per-script sidecar resolved from the linted file, and what
 * `eslint --cache` sees of either kind of sidecar: `per-script sidecars`.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { candidateDependencyOverrides } from '../../../packages/eslint-plugin/test/candidate/dependencies.js';

const packDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const pluginDir = join(packDir, '..', '..', 'packages', 'eslint-plugin');

/** The temporary project the tarballs are installed into, and the directory holding them. */
let projectDir: string;
let tarballDir: string;

/**
 * The consumer's config. Each fixture directory is one image with its own sidecar, so each gets
 * its own entry; `tuned` shows `no-root-commands` configured for a project with other conventions.
 * Paths are relative to the working directory, which every run below sets to the project.
 */
const CONSUMER_CONFIG = `import { defineConfig } from 'eslint/config';
import { entrypointConfig } from 'example-container-entrypoint-pack';

const image = (name, extra = {}) =>
  entrypointConfig({
    files: [\`docker/\${name}/*.sh\`],
    commandsFile: \`docker/\${name}/entrypoint.commands\`,
    ...extra,
  });

export default defineConfig([
  image('web'),
  image('worker'),
  image('clean'),
  image('handoff'),
  image('root'),
  image('tuned', {
    rootCommands: {
      commands: ['chown'],
      subcommands: { systemctl: { names: ['start'], argFlags: ['-H'] } },
      privilegeWrappers: ['doas'],
    },
  }),
]);
`;

/** A strict \`nodenext\` project that compiles the pack's sources against the installed tarballs. */
const PACK_TSCONFIG = {
  compilerOptions: {
    target: 'ES2022',
    module: 'nodenext',
    moduleResolution: 'nodenext',
    strict: true,
    exactOptionalPropertyTypes: true,
    verbatimModuleSyntax: true,
    skipLibCheck: false,
    types: ['node'],
    noEmit: true,
    rootDir: 'pack-src',
  },
  include: ['pack-src'],
};

/** One ESLint message, reduced to the fields these tests assert on. */
interface Message {
  readonly ruleId: string | null;
  readonly line: number;
  readonly column: number;
  readonly endLine?: number;
  readonly endColumn?: number;
  readonly message: string;
  readonly suggestions?: readonly {
    desc: string;
    fix: { range: [number, number]; text: string };
  }[];
}

/** The result of one ESLint CLI run: exit status, stderr, and messages keyed by project path. */
interface Run {
  readonly status: number | null;
  readonly stderr: string;
  readonly byFile: Record<string, Message[]>;
}

/** Runs the project's own `eslint` binary (never this repository's) on `files`. */
function runEslint(
  files: readonly string[],
  config = 'eslint.config.js',
  cwd: string = projectDir,
): Run {
  const result = spawnSync(
    join(projectDir, 'node_modules', '.bin', 'eslint'),
    ['--config', join(projectDir, config), '--format', 'json', ...files],
    { cwd, encoding: 'utf8' },
  );
  const byFile: Record<string, Message[]> = {};
  if (result.stdout !== '') {
    const results = JSON.parse(result.stdout) as { filePath: string; messages: Message[] }[];
    for (const entry of results) {
      byFile[entry.filePath.slice(projectDir.length + 1)] = entry.messages.map(
        ({ ruleId, line, column, endLine, endColumn, message, suggestions }) => ({
          ruleId,
          line,
          column,
          endLine,
          endColumn,
          message,
          ...(suggestions === undefined ? {} : { suggestions }),
        }),
      );
    }
  }
  return { status: result.status, stderr: result.stderr, byFile };
}

/** The messages of `file` from one rule. */
function fromRule(run: Run, file: string, ruleId: string): Message[] {
  return (run.byFile[file] ?? []).filter((message) => message.ruleId === ruleId);
}

/** The one suggestion of `report`; fails the test, naming the report, if there is not exactly one. */
function soleSuggestion(report: Message): NonNullable<Message['suggestions']>[number] {
  const suggestions = report.suggestions ?? [];
  expect(suggestions, report.message).toHaveLength(1);
  return suggestions[0];
}

/** Applies a suggestion's fix to `text` the way ESLint applies one. */
function applySuggestion(text: string, suggestion: NonNullable<Message['suggestions']>[number]) {
  const { range, text: inserted } = suggestion.fix;
  return text.slice(0, range[0]) + inserted + text.slice(range[1]);
}

beforeAll(() => {
  expect(
    existsSync(join(packDir, 'dist', 'index.js')),
    'dist/ is missing: build the pack first (the Nx `test` target does)',
  ).toBe(true);

  tarballDir = realpathSync(mkdtempSync(join(tmpdir(), 'entrypoint-pack-tarballs-')));
  const pack = (cwd: string): string => {
    const stdout = execFileSync(
      'npm',
      ['pack', '--json', '--ignore-scripts', '--pack-destination', tarballDir],
      { cwd, encoding: 'utf8' },
    );
    const [packed] = JSON.parse(stdout.slice(stdout.indexOf('['))) as [{ filename: string }];
    return join(tarballDir, packed.filename);
  };
  const tarballs = [pack(pluginDir), pack(packDir)];

  projectDir = realpathSync(mkdtempSync(join(tmpdir(), 'entrypoint-pack-project-')));
  writeFileSync(
    join(projectDir, 'package.json'),
    JSON.stringify({
      name: 'pack-consumer',
      version: '1.0.0',
      private: true,
      type: 'module',
      overrides: candidateDependencyOverrides(),
    }),
  );
  execFileSync(
    'npm',
    ['install', '--no-audit', '--no-fund', 'eslint@^10', '@types/node@^22', ...tarballs],
    { cwd: projectDir, encoding: 'utf8' },
  );

  cpSync(join(packDir, 'src'), join(projectDir, 'pack-src'), { recursive: true });
  cpSync(join(packDir, 'test', 'fixtures'), join(projectDir, 'docker'), { recursive: true });
  writeFileSync(join(projectDir, 'tsconfig.json'), JSON.stringify(PACK_TSCONFIG));
  writeFileSync(join(projectDir, 'eslint.config.js'), CONSUMER_CONFIG);

  const tsc = createRequire(join(packDir, 'package.json')).resolve('typescript/bin/tsc');
  const compiled = spawnSync(process.execPath, [tsc, '-p', 'tsconfig.json'], {
    cwd: projectDir,
    encoding: 'utf8',
  });
  // Compiling against the packed declarations is itself the first assertion.
  expect(`${compiled.stdout}${compiled.stderr}`).toBe('');
  expect(compiled.status).toBe(0);
}, 300_000);

afterAll(() => {
  for (const dir of [tarballDir, projectDir]) {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

/** The `sh/no-unused-declarations` report for a sidecar declaration at `source` (`path:line`). */
function unusedInSidecar(command: string, source: string): Message {
  return {
    ruleId: 'sh/no-unused-declarations',
    line: 1,
    column: 1,
    endLine: undefined,
    endColumn: undefined,
    message: `'${command}' is declared in ${source} but this script never uses it. Remove it there so the script's stated dependencies match what it runs.`,
  };
}

const EXEC_MESSAGE =
  'The last command of an entrypoint must be `exec`, so the service replaces the shell as PID 1 and receives signals.';

describe('documented exports', () => {
  it('every name the pack imports from the plugin appears in the packed documentation', () => {
    const installed = join(projectDir, 'node_modules', '@eslint-sh', 'eslint-plugin');
    const documentation = [
      join(installed, 'README.md'),
      ...readdirSync(join(installed, 'docs'))
        .filter((name) => name.endsWith('.md'))
        .map((name) => join(installed, 'docs', name)),
    ]
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n');

    const imported = new Set<string>();
    for (const file of readdirSync(join(packDir, 'src'))) {
      const source = ts.createSourceFile(
        file,
        readFileSync(join(packDir, 'src', file), 'utf8'),
        ts.ScriptTarget.ES2022,
      );
      for (const statement of source.statements) {
        if (!ts.isImportDeclaration(statement)) continue;
        if (!ts.isStringLiteral(statement.moduleSpecifier)) continue;
        if (!statement.moduleSpecifier.text.startsWith('@eslint-sh/eslint-plugin')) continue;
        const bindings = statement.importClause?.namedBindings;
        if (bindings && ts.isNamedImports(bindings)) {
          for (const element of bindings.elements) {
            imported.add((element.propertyName ?? element.name).text);
          }
        }
      }
    }

    const undocumented = [...imported].filter((name) => !documentation.includes(name));
    expect([...imported].sort()).toEqual([
      'DeclarationConvention',
      'FileDeclaredCommand',
      'LintedFile',
      'ShellCommandSite',
      'ShellNodeOf',
      'ShellSourceCode',
      'WrapperSpec',
      'defineShellRule',
    ]);
    expect(undocumented).toEqual([]);
  });
});

describe('entrypoint/require-exec-handoff', () => {
  it('reports the last command of web/entrypoint.sh and suggests exec', () => {
    const run = runEslint(['docker/web/entrypoint.sh']);
    const [report] = fromRule(run, 'docker/web/entrypoint.sh', 'entrypoint/require-exec-handoff');

    // Line 8 is `node server.js`, 14 characters.
    expect({ ...report, suggestions: undefined }).toEqual({
      ruleId: 'entrypoint/require-exec-handoff',
      line: 8,
      column: 1,
      endLine: 8,
      endColumn: 15,
      message: EXEC_MESSAGE,
      suggestions: undefined,
    });
    expect(report.suggestions?.map((suggestion) => suggestion.desc)).toEqual([
      'Run the last command with `exec`.',
    ]);
    const text = readFileSync(join(projectDir, 'docker/web/entrypoint.sh'), 'utf8');
    expect(applySuggestion(text, soleSuggestion(report))).toBe(
      [
        '#!/bin/sh',
        'set -eu',
        'apt-get install -y curl',
        'apt-get --version',
        'sudo chown app /data',
        'useradd -m app',
        'jq . /etc/app.json',
        'exec node server.js',
        '',
      ].join('\n'),
    );
  });

  it('is clean when the script ends with exec, even behind an assignment', () => {
    const run = runEslint(['docker/clean/entrypoint.sh']);

    // `PORT=8080 exec gosu app "$@"` hands off; `gosu` is declared and used.
    expect(run.byFile['docker/clean/entrypoint.sh']).toEqual([]);
    expect(run.status).toBe(0);
  });

  it('is clean for exec by path and for a script with no commands', () => {
    const run = runEslint(['docker/handoff/by-path.sh', 'docker/handoff/empty.sh']);

    expect(fromRule(run, 'docker/handoff/by-path.sh', 'entrypoint/require-exec-handoff')).toEqual(
      [],
    );
    expect(fromRule(run, 'docker/handoff/empty.sh', 'entrypoint/require-exec-handoff')).toEqual([]);
  });

  it('is clean when every branch hands off, through case, if/elif/else, a function, or command', () => {
    const names = ['case-dispatch', 'if-else', 'function-wrapper', 'command-exec', 'builtin-exec'];
    const run = runEslint(names.map((name) => `docker/handoff/${name}.sh`));

    // `case "$1" in web) exec ./web ;; *) exec "$@" ;; esac`; an `if`/`elif`/`else` of three
    // execs; `main() { exec app; }` then `main "$@"`; and `command exec app` and `builtin exec app`.
    for (const name of names) {
      const file = `docker/handoff/${name}.sh`;
      expect([name, fromRule(run, file, 'entrypoint/require-exec-handoff')]).toEqual([name, []]);
    }
  });

  it('reports shapes that are not a hand-off, with a suggestion only where exec is safe', () => {
    const files = [
      'background.sh',
      'builtin.sh',
      'case-branch-no-handoff.sh',
      'case-no-default.sh',
      'elif-no-else.sh',
      'function-falls-through.sh',
      'function-no-handoff.sh',
      'function-recursive.sh',
      'function.sh',
      'if-branch-no-handoff.sh',
      'if-last.sh',
      'piped.sh',
      'redirect-only.sh',
    ].map((name) => `docker/handoff/${name}`);
    const run = runEslint(files);

    const summary = files.map((file) => {
      const [report] = fromRule(run, file, 'entrypoint/require-exec-handoff');
      return [
        file,
        report.line,
        report.column,
        report.endLine,
        report.endColumn,
        report.suggestions?.length ?? 0,
      ];
    });
    expect(summary).toEqual([
      // `app &`: backgrounding leaves the shell running.
      ['docker/handoff/background.sh', 2, 1, 2, 6, 0],
      // `cd /srv`: `exec cd` would fail, since cd is a builtin.
      ['docker/handoff/builtin.sh', 2, 1, 2, 8, 0],
      // `*) echo "usage"; app ;;` is the last arm of a 4-line `case` ending in `esac`.
      ['docker/handoff/case-branch-no-handoff.sh', 2, 1, 5, 5, 0],
      // A `case` with no `*)` arm falls through for any other word.
      ['docker/handoff/case-no-default.sh', 2, 1, 4, 5, 0],
      // An `elif` chain with no `else` falls through when both conditions fail.
      ['docker/handoff/elif-no-else.sh', 2, 1, 6, 3, 0],
      // `main() { if …; then exec app; fi; }`: the function can return without exec.
      ['docker/handoff/function-falls-through.sh', 3, 1, 3, 5, 0],
      // `main() { app; }`: the function's own last command is not a hand-off.
      ['docker/handoff/function-no-handoff.sh', 3, 1, 3, 5, 0],
      // `main() { main; }` only calls itself.
      ['docker/handoff/function-recursive.sh', 3, 1, 3, 5, 0],
      // `run`: a function of the script, which exec cannot launch.
      ['docker/handoff/function.sh', 3, 1, 3, 4, 0],
      // An `else` branch that runs `app --fallback` without exec.
      ['docker/handoff/if-branch-no-handoff.sh', 2, 1, 6, 3, 0],
      // An `if` with no `else` falls through when the condition fails.
      ['docker/handoff/if-last.sh', 2, 1, 4, 3, 0],
      // `app | tee /var/log/app.log` is 26 characters: a pipeline is not a single hand-off.
      ['docker/handoff/piped.sh', 2, 1, 2, 27, 0],
      // `exec >/var/log/app.log` rewires descriptors and runs nothing.
      ['docker/handoff/redirect-only.sh', 2, 1, 2, 23, 0],
    ]);
  });

  it('inserts exec after multibyte text, in UTF-16 offsets, behind an assignment', () => {
    const run = runEslint(['docker/worker/entrypoint.sh']);
    const [report] = fromRule(
      run,
      'docker/worker/entrypoint.sh',
      'entrypoint/require-exec-handoff',
    );

    // Line 3 is `echo "起動中 🚀"; LANG=ja_JP.UTF-8 node "日本語/サーバー.js" --name "café"`. Its last
    // statement starts at column 16, after 15 UTF-16 units (the emoji counts two), though
    // `echo "起動中 🚀";` is 22 bytes of UTF-8; it ends at column 65.
    expect({ ...report, suggestions: undefined }).toEqual({
      ruleId: 'entrypoint/require-exec-handoff',
      line: 3,
      column: 16,
      endLine: 3,
      endColumn: 65,
      message: EXEC_MESSAGE,
      suggestions: undefined,
    });
    // The insertion offset is 61: 10 + 19 characters of lines 1 and 2, then 15 + 17 on line 3.
    expect(report.suggestions?.[0].fix).toEqual({ range: [61, 61], text: 'exec ' });

    const text = readFileSync(join(projectDir, 'docker/worker/entrypoint.sh'), 'utf8');
    expect(applySuggestion(text, soleSuggestion(report))).toBe(
      [
        '#!/bin/sh',
        '# Démarrage 日本語 🚀',
        'echo "起動中 🚀"; LANG=ja_JP.UTF-8 exec node "日本語/サーバー.js" --name "café"',
        '',
      ].join('\n'),
    );
    // The sidecar's own multibyte comment does not disturb the script's positions.
    expect(run.byFile['docker/worker/entrypoint.sh'].map((message) => message.ruleId)).toEqual([
      'entrypoint/require-exec-handoff',
    ]);
  });
});

describe('entrypoint/no-root-commands', () => {
  it('reports the default root commands, subcommands and sudo, and nothing else', () => {
    const run = runEslint(['docker/web/entrypoint.sh']);

    expect(fromRule(run, 'docker/web/entrypoint.sh', 'entrypoint/no-root-commands')).toEqual([
      {
        // `apt-get install -y curl` is 23 characters; `apt-get --version` (line 4) is not reported.
        ruleId: 'entrypoint/no-root-commands',
        line: 3,
        column: 1,
        endLine: 3,
        endColumn: 24,
        message:
          '`apt-get install` needs root; do it while building the image, not in the entrypoint.',
      },
      {
        // `sudo chown app /data` is 20 characters.
        ruleId: 'entrypoint/no-root-commands',
        line: 5,
        column: 1,
        endLine: 5,
        endColumn: 21,
        message: '`sudo` asks for root; the entrypoint should already run as the service user.',
      },
      {
        // `useradd -m app` is 14 characters.
        ruleId: 'entrypoint/no-root-commands',
        line: 6,
        column: 1,
        endLine: 6,
        endColumn: 15,
        message: '`useradd` needs root; do it while building the image, not in the entrypoint.',
      },
    ]);
  });

  it('finds the subcommand past the default options that take an operand, and by basename', () => {
    const run = runEslint(['docker/root/entrypoint.sh']);
    const root = fromRule(run, 'docker/root/entrypoint.sh', 'entrypoint/no-root-commands');

    // Line → length of the command (the report ends one column after it). Not reported:
    // line 6 `apt-get --version` and line 9 `apk info`, which have no listed subcommand.
    // Absolute env follows its command; absolute sudo still requests privileges.
    expect(
      root.map(({ line, column, endColumn, message }) => [line, column, endColumn, message]),
    ).toEqual([
      // `apt-get -t stable install curl`: `-t` takes `stable` (30 characters).
      [
        2,
        1,
        31,
        '`apt-get install` needs root; do it while building the image, not in the entrypoint.',
      ],
      // `apt-get -o Acquire::Retries=3 install curl` (42).
      [
        3,
        1,
        43,
        '`apt-get install` needs root; do it while building the image, not in the entrypoint.',
      ],
      // `apt-get --target-release stable remove curl` (43).
      [
        4,
        1,
        44,
        '`apt-get remove` needs root; do it while building the image, not in the entrypoint.',
      ],
      // `apt-get -oAcquire::Retries=3 update`: the attached form is one word (35).
      [
        5,
        1,
        36,
        '`apt-get update` needs root; do it while building the image, not in the entrypoint.',
      ],
      // `apk --repository http://x add curl` (34).
      [7, 1, 35, '`apk add` needs root; do it while building the image, not in the entrypoint.'],
      // `apk -X http://x del curl` (24).
      [8, 1, 25, '`apk del` needs root; do it while building the image, not in the entrypoint.'],
      // `/usr/sbin/useradd bob` (21): matched by basename.
      [10, 1, 22, '`useradd` needs root; do it while building the image, not in the entrypoint.'],
      // `/usr/bin/sudo true` (18): a privilege wrapper run by path.
      [11, 1, 19, '`sudo` asks for root; the entrypoint should already run as the service user.'],
      // `/usr/bin/env /usr/sbin/useradd bob` (34): the absolute wrapper follows useradd.
      [12, 1, 35, '`useradd` needs root; do it while building the image, not in the entrypoint.'],
    ]);
  });

  it('honors configured commands, subcommands with option operands, and wrappers', () => {
    const run = runEslint(['docker/tuned/entrypoint.sh']);

    expect(run.byFile['docker/tuned/entrypoint.sh']).toEqual([
      {
        // `doas setcap cap_net_bind_service=+ep /usr/bin/app` is 49 characters.
        ruleId: 'entrypoint/no-root-commands',
        line: 2,
        column: 1,
        endLine: 2,
        endColumn: 50,
        message: '`doas` asks for root; the entrypoint should already run as the service user.',
      },
      {
        // `systemctl -H host start app`: `-H` takes `host`, so `start` is the subcommand (27
        // characters). `systemctl status app` (line 4) is not reported.
        ruleId: 'entrypoint/no-root-commands',
        line: 3,
        column: 1,
        endLine: 3,
        endColumn: 28,
        message:
          '`systemctl start` needs root; do it while building the image, not in the entrypoint.',
      },
      {
        // The configured list is `chown` only; the default `useradd` and friends no longer apply.
        ruleId: 'entrypoint/no-root-commands',
        line: 5,
        column: 1,
        endLine: 5,
        endColumn: 16,
        message: '`chown` needs root; do it while building the image, not in the entrypoint.',
      },
    ]);
  });
});

describe('the sidecar convention', () => {
  it('reports a declared command the script never runs, naming the sidecar and its line', () => {
    const run = runEslint(['docker/web/entrypoint.sh']);

    // web/entrypoint.commands declares `git` on line 8, and the script never runs it.
    // `apt-get`, `sudo`, `chown`, `useradd`, `jq` and `node` are used. A file declaration is
    // reported at the start of the script, with no end, and the message says where it is.
    expect(fromRule(run, 'docker/web/entrypoint.sh', 'sh/no-unused-declarations')).toEqual([
      unusedInSidecar('git', 'docker/web/entrypoint.commands:8'),
    ]);
    // No removeDeclaration hook: a fix cannot edit the sidecar, so there is no autofix.
    expect(run.status).toBe(1);
  });

  it('matches declarations by the exact spelling the script uses', () => {
    const run = runEslint(['docker/tuned/entrypoint.sh']);

    // tuned/entrypoint.commands declares doas, setcap, systemctl, chown and app: all used, none
    // missing, so the rule is silent. Dropping nothing from the list proves declarations count.
    expect(fromRule(run, 'docker/tuned/entrypoint.sh', 'sh/no-undeclared-commands')).toEqual([]);
    expect(fromRule(run, 'docker/tuned/entrypoint.sh', 'sh/no-unused-declarations')).toEqual([]);

    // by-path.sh runs `/usr/local/bin/app`, which the sidecar spells `app`.
    const handoff = runEslint(['docker/handoff/by-path.sh']);
    expect(fromRule(handoff, 'docker/handoff/by-path.sh', 'sh/no-undeclared-commands')).toEqual([
      {
        ruleId: 'sh/no-undeclared-commands',
        line: 2,
        column: 6,
        endLine: 2,
        endColumn: 24,
        message:
          "'/usr/local/bin/app' is used but not declared. Declare it with the project's declaration convention.",
      },
    ]);
  });

  it('keeps each image to its own sidecar', () => {
    const run = runEslint(['docker/clean/entrypoint.sh', 'docker/worker/entrypoint.sh']);

    // clean declares only `gosu` and worker only `node`: neither sees the other's list.
    expect(fromRule(run, 'docker/clean/entrypoint.sh', 'sh/no-undeclared-commands')).toEqual([]);
    expect(fromRule(run, 'docker/worker/entrypoint.sh', 'sh/no-undeclared-commands')).toEqual([]);
    expect(fromRule(run, 'docker/worker/entrypoint.sh', 'sh/no-unused-declarations')).toEqual([]);
  });

  it('parses names, comments and multibyte text at load time', () => {
    const script = [
      "import { parseCommandsList } from 'example-container-entrypoint-pack';",
      'const text = "# café 🚀\\n  jq   curl # trailing\\r\\nnode\\n\\n# 日本語 only\\nc#sharp jq\\n";',
      'console.log(JSON.stringify(parseCommandsList(text)));',
    ].join('\n');
    const stdout = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: projectDir,
      encoding: 'utf8',
    });

    // A `#` starts a comment only at the start of a word, and a repeated name stays repeated.
    expect(JSON.parse(stdout)).toEqual(['jq', 'curl', 'node', 'c#sharp', 'jq']);
  });

  it('records the line of each name, counting CRLF and multibyte lines', () => {
    const script = [
      "import { parseCommandsEntries } from 'example-container-entrypoint-pack';",
      'const text = "# café 🚀\\r\\n  jq   curl # trailing\\r\\n\\r\\n日本 node\\n";',
      'console.log(JSON.stringify(parseCommandsEntries(text)));',
    ].join('\n');
    const stdout = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: projectDir,
      encoding: 'utf8',
    });

    expect(JSON.parse(stdout)).toEqual([
      { name: 'jq', line: 2 },
      { name: 'curl', line: 2 },
      { name: '日本', line: 4 },
      { name: 'node', line: 4 },
    ]);
  });

  it('fails the config naming the resolved path and the working directory', () => {
    const cwd = join(projectDir, 'docker', 'web');
    writeFileSync(
      join(projectDir, 'relative.config.js'),
      `import { entrypointConfig } from 'example-container-entrypoint-pack';
export default [
  entrypointConfig({ files: ['**/*.sh'], commandsFile: 'docker/web/entrypoint.commands' }),
];
`,
    );
    // Run from docker/web, the relative path points at docker/web/docker/web/….
    const run = runEslint(['entrypoint.sh'], 'relative.config.js', cwd);

    expect(run.status).toBe(2);
    expect(run.stderr).toContain(
      `Cannot read the commands sidecar file 'docker/web/entrypoint.commands' ` +
        `(resolved to '${cwd}/docker/web/entrypoint.commands'; ` +
        `relative paths resolve against the working directory '${cwd}').`,
    );
  });

  it('works from a subdirectory when the config builds the path from import.meta.url', () => {
    const cwd = join(projectDir, 'docker', 'web');
    writeFileSync(
      join(projectDir, 'anchored.config.js'),
      `import { fileURLToPath } from 'node:url';
import { entrypointConfig } from 'example-container-entrypoint-pack';
export default [
  entrypointConfig({
    files: ['**/*.sh'],
    commandsFile: fileURLToPath(new URL('./docker/web/entrypoint.commands', import.meta.url)),
  }),
];
`,
    );
    const run = runEslint(['entrypoint.sh'], 'anchored.config.js', cwd);

    expect(run.stderr).toBe('');
    // The sidecar is shown relative to the working directory, docker/web.
    expect(fromRule(run, 'docker/web/entrypoint.sh', 'sh/no-unused-declarations')).toEqual([
      unusedInSidecar('git', 'entrypoint.commands:8'),
    ]);
  });

  it('fails the config when the sidecar file does not exist', () => {
    writeFileSync(
      join(projectDir, 'ghost.config.js'),
      `import { entrypointConfig } from 'example-container-entrypoint-pack';
export default [
  entrypointConfig({ files: ['**/*.sh'], commandsFile: 'docker/ghost/entrypoint.commands' }),
];
`,
    );
    const run = runEslint(['docker/web/entrypoint.sh'], 'ghost.config.js');

    expect(run.status).toBe(2);
    expect(run.stderr).toContain(
      `Cannot read the commands sidecar file 'docker/ghost/entrypoint.commands' ` +
        `(resolved to '${projectDir}/docker/ghost/entrypoint.commands'; `,
    );
  });
});

describe('per-script sidecars', () => {
  /** One config entry for every image: each script is checked against its own sidecar. */
  const PER_SCRIPT_CONFIG = `import { entrypointConfig } from 'example-container-entrypoint-pack';
export default [entrypointConfig({ files: ['**/entrypoint.sh'] })];
`;

  beforeAll(() => {
    writeFileSync(join(projectDir, 'per-script.config.js'), PER_SCRIPT_CONFIG);
  });

  it('checks each script against the sidecar next to it, with one config entry', () => {
    const run = runEslint(
      ['docker/web/entrypoint.sh', 'docker/worker/entrypoint.sh', 'docker/clean/entrypoint.sh'],
      'per-script.config.js',
    );

    // web's own sidecar declares git on line 8; worker's declares only node and clean's only gosu,
    // so neither sees web's list or each other's.
    expect(fromRule(run, 'docker/web/entrypoint.sh', 'sh/no-unused-declarations')).toEqual([
      unusedInSidecar('git', 'docker/web/entrypoint.commands:8'),
    ]);
    expect(fromRule(run, 'docker/web/entrypoint.sh', 'sh/no-undeclared-commands')).toEqual([]);
    for (const file of ['docker/worker/entrypoint.sh', 'docker/clean/entrypoint.sh']) {
      expect(fromRule(run, file, 'sh/no-undeclared-commands')).toEqual([]);
      expect(fromRule(run, file, 'sh/no-unused-declarations')).toEqual([]);
    }
  });

  it('resolves the sidecar from the linted file, not from the working directory', () => {
    // Run from docker/web: the sidecar is still the one beside the script, shown relative to cwd.
    const run = runEslint(
      ['entrypoint.sh'],
      'per-script.config.js',
      join(projectDir, 'docker', 'web'),
    );

    expect(run.stderr).toBe('');
    expect(fromRule(run, 'docker/web/entrypoint.sh', 'sh/no-unused-declarations')).toEqual([
      unusedInSidecar('git', 'entrypoint.commands:8'),
    ]);
  });

  /**
   * Copies the web image to a fresh directory, lints it twice with `--cache` under `config`,
   * removing its stale `git` line between the runs, and returns both runs' unused reports.
   */
  function cacheAcrossSidecarEdit(directory: string, config: string) {
    const dir = join(projectDir, directory);
    cpSync(join(projectDir, 'docker', 'web'), dir, { recursive: true });
    writeFileSync(join(projectDir, `${directory}.config.js`), config);
    const lint = () => {
      const result = spawnSync(
        join(projectDir, 'node_modules', '.bin', 'eslint'),
        [
          '--config',
          join(projectDir, `${directory}.config.js`),
          '--cache',
          '--cache-location',
          join(projectDir, `${directory}.eslintcache`),
          '--format',
          'json',
          `${directory}/entrypoint.sh`,
        ],
        { cwd: projectDir, encoding: 'utf8' },
      );
      const [entry] = JSON.parse(result.stdout) as [{ messages: Message[] }];
      return entry.messages
        .filter((message) => message.ruleId === 'sh/no-unused-declarations')
        .map((message) => message.message);
    };
    const before = lint();
    const sidecar = join(dir, 'entrypoint.commands');
    writeFileSync(sidecar, readFileSync(sidecar, 'utf8').replace('git\n', ''));
    return { before, after: lint() };
  }

  it('eslint --cache does not see a per-script sidecar edit: it reuses the stale result', () => {
    const { before, after } = cacheAcrossSidecarEdit(
      'cache-per-script',
      `import { entrypointConfig } from 'example-container-entrypoint-pack';
export default [entrypointConfig({ files: ['cache-per-script/*.sh'] })];
`,
    );
    const stale = unusedInSidecar('git', 'cache-per-script/entrypoint.commands:8').message;
    expect(before).toEqual([stale]);
    expect(after).toEqual([stale]);
  });

  it('eslint --cache sees an edit to a commandsFile sidecar, read when the config loads', () => {
    const { before, after } = cacheAcrossSidecarEdit(
      'cache-commands-file',
      `import { entrypointConfig } from 'example-container-entrypoint-pack';
export default [
  entrypointConfig({
    files: ['cache-commands-file/*.sh'],
    commandsFile: 'cache-commands-file/entrypoint.commands',
  }),
];
`,
    );
    expect(before).toEqual([
      unusedInSidecar('git', 'cache-commands-file/entrypoint.commands:8').message,
    ]);
    expect(after).toEqual([]);
  });
});
