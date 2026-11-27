/**
 * `shebangShell`: which interpreter a shebang's `env` form runs, for the `env`
 * spellings at the edges of the reading: `--` before the command (with
 * `NAME=value` assignments still read as assignments after it), the
 * `--split-string=` long form of `-S`, and runs of whitespace between words.
 * Inputs are the shebang text after `#!`; expected values are the basename of
 * the command `env` would run, per GNU coreutils `env`.
 *
 * @see https://www.gnu.org/software/coreutils/manual/html_node/env-invocation.html
 * @see docs/rules/require-shebang.md — "through `env` named by absolute path"
 */
import { describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  EnvReadBudget,
  readShebangInvocation,
  shebangShell,
} from '../src/rules/shebang-interpreter.js';
import { parseSetArguments, shebangOptionChanges } from '../src/rules/set-options.js';
import { verifyShell } from './helpers.js';

function supportsGnuEnv(version: string): boolean {
  const match = /^env \(GNU coreutils\) (\d+)\.(\d+)(?:[.\s]|$)/u.exec(version);
  if (match === null) return false;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  return major > 9 || (major === 9 && minor >= 7);
}

const envPath = process.env.ESLINT_SH_TEST_GNU_ENV ?? '/usr/bin/env';
const nativeEnvironment = { PATH: '/usr/bin:/bin', LC_ALL: 'C' };
const envVersion =
  process.platform === 'linux'
    ? spawnSync(envPath, ['--version'], { encoding: 'utf8', env: nativeEnvironment })
    : undefined;
const gnuEnv = envVersion?.status === 0 && supportsGnuEnv(envVersion.stdout) ? envPath : undefined;

function runShebang(source: string, value?: string) {
  const dir = mkdtempSync(join(tmpdir(), 'native-shebang-'));
  const script = join(dir, 'script.sh');
  try {
    writeFileSync(script, source, { mode: 0o700 });
    return spawnSync(script, [], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        ...nativeEnvironment,
        ESLINT_SH_TEST_ENV_VALUE: value,
        X: value,
      },
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function runGnuShebang(argument: string, body: string, value?: string) {
  if (gnuEnv === undefined) return undefined;
  return runShebang(`#!${gnuEnv} ${argument}\n${body}`, value);
}

function expectInterpreterDiagnostics(source: string, shell?: 'bash' | 'posix'): void {
  for (const dialect of ['posix', 'bash'] as const) {
    const messageId =
      shell === undefined
        ? 'unrecognizedInterpreter'
        : shell === dialect
          ? undefined
          : dialect === 'bash'
            ? 'posixShebangBashDialect'
            : 'bashShebangPosixDialect';
    expect(
      verifyShell(source, {
        languageOptions: { dialect },
        rules: { 'sh/require-shebang': 'error', 'sh/shebang-matches-dialect': 'error' },
      }).map((message) => message.messageId),
      source,
    ).toEqual(messageId === undefined ? [] : [messageId]);
  }
}

function expectShebangDiagnostics(argument: string, body: string, shell?: 'bash' | 'posix'): void {
  expectInterpreterDiagnostics(`#!/usr/bin/env ${argument}\n${body}`, shell);
}

const DASH_STRICT_BODY = "case $- in *u*e*|*e*u*) printf 'OK\\n';; esac\n";

function expectBoundedEnvReading(argument: string, budget: number, expected: string): void {
  let keys = 0;
  const stringify = JSON.stringify;
  const spy = vi.spyOn(JSON, 'stringify').mockImplementation((...args) => {
    if (++keys > budget) throw new Error('GNU env reader exceeded its linear key budget');
    return stringify(...args);
  });
  let shell: string | undefined;
  try {
    shell = shebangShell('/usr/bin/env ' + argument);
  } finally {
    spy.mockRestore();
  }
  expect(shell).toBe(expected);
  expect(keys).toBeGreaterThan(0);
}

function expectStrictShebang(
  argument: string,
  dialect: 'bash' | 'posix' | 'zsh',
  body: string,
  accepted: boolean,
  requiredOptions?: readonly string[],
): void {
  expect(
    verifyShell('#!/usr/bin/env ' + argument + '\n' + body, {
      languageOptions: { dialect },
      settings: { sh: { strictModePrologue: { allowShebangOnly: true } } },
      rules: { 'sh/require-strict-mode': ['error', { requiredOptions }] },
    }).map((message) => message.messageId),
    argument,
  ).toEqual(accepted ? [] : ['missingStrictMode']);
}

const differentialShells = ['bash', 'dash', 'sh'] as const;

function differentialArguments(shell: (typeof differentialShells)[number]): string[] {
  const command = './' + shell;
  const forms = [
    (words: string) => '-S ' + words,
    (words: string) => '--split-s=' + words,
    (words: string) => "-S --s '" + words + "'",
  ];
  const common = [
    '',
    '-e',
    '-u',
    '-eu',
    '-eu +e',
    '-eu +u',
    '+ -eu',
    '-eu +',
    '-eu --',
    '-eu -',
    '- -eu',
    '-eu -- +',
    '-eu /dev/null',
    '-eu -- /dev/null',
    '-eu - /dev/null',
    '-eu ""',
    '"-eu x"',
    '"-eu\tx"',
    '-eu -c "printf command"',
    '-eu -s',
    shell === 'sh' ? '-euB -c ":"' : '-euB',
  ];
  const startup =
    shell === 'bash'
      ? [
          '--posix -eu',
          '-e -O extglob -u',
          '-eu -O extglob',
          '-eu -O unknown_shopt',
          '-eu --posix',
          '--rcfile "${X}" -eu',
          '-eu -opipefail',
          '-eou pipefail',
        ]
      : shell === 'dash'
        ? ['-euI', '-euV', '-eu -o noclobber', '-eu -s +s', '-eu -o posix']
        : [
            '-euo pipefail',
            '-eou pipefail',
            '-eu +i',
            '-euV -- /dev/null',
            '-euV /dev/null',
            '-euV -c "printf command"',
            '-euV -s',
            '-eu -O extglob',
          ];

  const otherHeaders = [
    command,
    command + '\r',
    command + '\v',
    command + '\f',
    command + '\u00a0',
    command + ' \t\x00suffix',
    '-S ' + command + '\r-eu',
    '-S ' + command + ' -eu\r',
    '-S ' + command + ' "-eu\r"',
    '-S --ignore-e --uns= --chdi=. ' + command + ' -eu',
    '-S --ign ' + command + ' -eu',
    '-S -- --ign ' + command + ' -eu',
    '-S -- =yes MODE="a b" ' + command + ' -eu',
    "-S --spl='" + command + " -eu'",
    '-S --unset="" ' + command + ' -eu',
    '-iS -u ${X} -C. ' + command + ' -eu',
  ];
  return [
    ...forms.flatMap((form) => common.map((flags) => form((command + ' ' + flags).trimEnd()))),
    ...startup.map((flags) => '--split-s=' + command + ' ' + flags),
    ...otherHeaders,
  ];
}

it.skipIf(gnuEnv === undefined)(
  'matches native GNU env interpreter selection and argv for generated shebangs',
  () => {
    if (gnuEnv === undefined) return;
    const root = mkdtempSync(join(tmpdir(), 'gnu-shebang-differential-'));
    const script = join(root, 'script.sh');
    const body = ':\n';
    try {
      // A fixture executable records what env hands it, including the path
      // from the kernel. Its own interpreter never sees those words as flags.
      for (const shell of differentialShells) {
        const wrapper = "#!/bin/dash\nprintf '%s\\0' " + shell + ' "$@"\n';
        writeFileSync(join(root, shell), wrapper, { mode: 0o700 });
      }
      for (const argument of differentialShells.flatMap(differentialArguments)) {
        writeFileSync(script, '#!' + gnuEnv + ' ' + argument + '\n' + body, { mode: 0o700 });
        const run = spawnSync(script, [], {
          cwd: root,
          encoding: 'utf8',
          env: nativeEnvironment,
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: 2_000,
        });
        expect(run.error, argument).toBeUndefined();
        expect(run.signal, argument).toBeNull();
        expect([0, 125, 127], argument).toContain(run.status);
        const invocation = readShebangInvocation('/usr/bin/env ' + argument + '\n');
        if (run.status === 0) {
          expect(run.stdout.endsWith('\x00'), argument).toBe(true);
          const [shell, ...args] = run.stdout.slice(0, -1).split('\x00');
          expect(args.pop(), argument).toBe(script);
          expect(invocation?.shell, argument).toBe(shell);
          const resolved = invocation?.args ?? [];
          if (resolved.includes(null)) {
            for (const [index, arg] of resolved.entries()) {
              if (arg !== null) expect(args[index], argument).toBe(arg);
            }
          } else {
            expect(args, argument).toEqual(resolved);
          }
          expectShebangDiagnostics(argument, body, shell === 'bash' ? 'bash' : 'posix');
        } else {
          // A 127 means env parsed the command but could not find it.
          if (run.status === 125) expect(invocation, argument).toBeUndefined();
          expectShebangDiagnostics(argument, body);
        }
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
  30_000,
);

function expectParsedStartupCredit(header: string, envChangesStartup = false): void {
  const invocation = header.startsWith('#!')
    ? readShebangInvocation(header.slice(2) + '\n')
    : undefined;
  const args = invocation?.args ?? [];
  // origin/main tokenized the header with split(/\s+/u). Its option parser
  // supplies the complete result when the resolved arguments fit those tokens.
  const singleTokens = args.every((arg) => arg === null || arg.split(/\s+/u).length === 1);
  expect(shebangOptionChanges(header + '\n:\n'), header).toEqual(
    envChangesStartup || !singleTokens ? [] : parseSetArguments(args).changes,
  );
}

it.each([
  ['direct dash rejects one startup argument containing a blank', '#!/bin/dash -eu x', '-eu x', 2],
  [
    'dash rejects one quoted GNU env startup argument containing a blank',
    '#!/usr/bin/env -S /bin/dash "-eu x"',
    '-eu x',
    2,
  ],
  ['direct dash credits a valid startup cluster', '#!/bin/dash -eu', '-eu', 0],
  ['GNU env dash credits a valid startup cluster', '#!/usr/bin/env -S dash -eu', '-eu', 0],
] as const)('%s', (_name, header, argument, status) => {
  const usesEnv = header.startsWith('#!/usr/bin/env ');
  const source = header + '\n' + DASH_STRICT_BODY;
  const native = usesEnv
    ? runGnuShebang(header.slice('#!/usr/bin/env '.length), DASH_STRICT_BODY)
    : process.platform === 'linux'
      ? runShebang(source)
      : undefined;
  if (native !== undefined) {
    expect(native).toMatchObject({ status, stdout: status === 0 ? 'OK\n' : '' });
  }
  expect(readShebangInvocation(header.slice(2) + '\n')?.args).toEqual([argument]);
  const messages = verifyShell(source, {
    languageOptions: { dialect: 'posix' },
    settings: { sh: { strictModePrologue: { allowShebangOnly: true } } },
    rules: { 'sh/require-strict-mode': ['error', { requiredOptions: ['errexit', 'nounset'] }] },
  });
  expect(
    messages.map((message) => message.messageId),
    header,
  ).toEqual(status === 0 ? [] : ['missingStrictMode']);
  if (status !== 0) expect(messages[0].message).toContain('errexit, nounset');
});

it('preserves the recognized prefix before a malformed in-script set flag', () => {
  expect(
    verifyShell("#!/bin/dash\nset '-eu x'\n:\n", {
      languageOptions: { dialect: 'posix' },
      rules: { 'sh/require-strict-mode': ['error', { requiredOptions: ['errexit', 'nounset'] }] },
    }),
  ).toEqual([]);
});

it.each([
  ['dash -euV retains credit for errexit and nounset', '-S /bin/dash -euV', 'posix'],
  [
    'Bash -eu before -O extglob retains credit for errexit and nounset',
    '-S /bin/bash -eu -O extglob',
    'bash',
  ],
] as const)('%s', (_name, argument, dialect) => {
  const native = runGnuShebang(argument, DASH_STRICT_BODY);
  if (native !== undefined) expect(native).toMatchObject({ status: 0, stdout: 'OK\n' });
  expectStrictShebang(argument, dialect, DASH_STRICT_BODY, true, ['errexit', 'nounset']);
});

it('matches origin/main startup credit for generated GNU env argv without embedded separators', () => {
  for (const shell of differentialShells) {
    for (const argument of differentialArguments(shell)) {
      expectParsedStartupCredit(
        '#!/usr/bin/env ' + argument,
        argument.includes(' --chdi=. ') || argument.startsWith('-iS -u ${X} -C. '),
      );
    }
  }
});

// These are the startup and argument-resolution reproducers from the review
// rounds. The performance cases also have their own bounded-work tests.
const reviewedEnvArguments = [
  // Round 1
  '-S bash -euo pipefail -O extglob',
  '-S bash --posix -euo pipefail',
  '--split-s=dash -euB',
  '-S dash -euB',
  "-S -S '-- ${X}#comment=yes' /bin/dash -eu",
  '--split-s=-S \'-u "${X}"\' /bin/dash -eu',
  '-S -u "${X}" /bin/dash -eu',
  '-iS ' + '-a ${X} -i --s= '.repeat(14) + '-ax dash',
  'dash\r',
  // Rounds 2 and 3
  '-S sh -euV',
  '-S sh -euI',
  '-S sh -eu -O extglob',
  '--split-s=bash -eu /dev/null',
  '--split-s=dash -eu /dev/null',
  '-S bash -eu -- /dev/null',
  '-S dash -eu - /dev/null',
  // Round 4
  '--split-s=sh -eu -- /dev/null',
  '--split-s=sh -eu -c "printf COMMAND"',
  '--split-s=sh -eu -s',
  '--split-s=sh -euB',
  '-S sh -eu -- /dev/null',
  '-S sh -eu -c "printf COMMAND"',
  '-S sh -eu -s',
  '-S sh -euB',
  '-S -i -u ${X} -u ${X} /bin/dash -eu',
  "-S -i -S '-u ${X}' -u ${X} /bin/dash -eu",
  '-S bash --rcfile "${X}" -eu',
  '-S bash -o vi',
  '-S bash -o emacs',
  'dash\v',
  'dash\f',
  'dash\u00a0',
  // Rounds 5 and 6
  '-S sh -eu +',
  '-S sh + -eu',
  ...['ksh', 'mksh', 'zsh'].flatMap((shell) =>
    ['+', '-'].map((sign) => `-S ${shell} -euo pipefail ${sign}`),
  ),
  '-S ' +
    Array.from({ length: 8 }, (_, i) => "-S '-a ${X" + String(i) + "}#x /bin/dash' ").join('') +
    '/bin/dash',
  "-S --s './dash'",
  ...[8, 29, 30, 100, 8_192].map((n) => '-S'.repeat(n) + ' /bin/dash -eu'),
  // Rounds 7 and 8
  '-S zsh -C',
  '-S zsh -a',
  '-S zsh -o noclobber',
  '-S zsh -o allexport',
  '-S ksh -eu +-clobber',
  '-S mksh -eu -opipefail',
  '-S mksh -eu -onoclobber',
  // Round 9
  '-S ./ksh --no-noglob -euo pipefail',
  '-S ./ksh -o no-noclobber -eu',
  '-S ./ksh --no-glob -eu',
  '-S bash -r +r -eu',
  '-S bash -eu -r +r',
  '-S bash --restricted -eu +r',
  '-S bash +r -eu',
  '-S ./sh -euo pipefail',
  '-S ./sh -epu',
  '-S ./sh -eu +i',
  '-S ./ksh -eu -o pipe_fail',
  '-S ./ksh -eu -o pipe-fail',
  '-S ./ksh -eu --pipe',
  '-S ./ksh +B +o posix',
  '-S ./ksh +B +o posix -B',
  '-S ./ksh -o posix +o posix',
  '-S dash -o emacs',
  '-S dash -o vi',
  '-S ./ksh --privileged',
  '-S ./mksh -oprivileged',
  '-S ./ksh -o privileged',
  '-S ./mksh -o privileged',
  // Rounds 10 and 11
  '-S ./zsh -eu -r +r',
  '-S ./zsh -o braceexpand -o no_badpattern',
  '-S ./zsh -o noglob -o extended_glob',
  '-S ./sh -euV',
  '-S ./sh -eu +V',
  '-S ./zsh -eb',
  ...['ksh', 'mksh'].flatMap((shell) => ['+c', '+cu'].map((flags) => `-S ./${shell} -eu ${flags}`)),
  '-S ./ksh -eu +-rc',
  '--split-s=/bin/bash -eu -t',
  '--split-s=/bin/bash -eu',
  '-S /bin/bash -eu -t',
  '--split-s=./sh -euo nolog',
  '-S ./sh -euo nolog',
  '--split-s=./sh -euo pipefail',
  ...['bash', 'dash'].flatMap((shell) =>
    ['', '#comment'].map(
      (suffix) => '-S ./' + shell + ' -eu ${ESLINT_SH_UNUSED_REVIEW_VAR}' + suffix,
    ),
  ),
  ...['bash', 'dash', 'zsh'].map((shell) => '-S ./' + shell + ' -m'),
  '-S ./sh -eu -O extglob',
  '-S ./ksh -eu --noerrexit',
];

it('applies the shared option parser and startup guards to the review reproducers', () => {
  for (const argument of reviewedEnvArguments)
    expectParsedStartupCredit('#!/usr/bin/env ' + argument);
  for (const header of ['\ufeff#!/usr/bin/env -S bash -eu', '\ufeff#!/bin/dash -eu']) {
    expectParsedStartupCredit(header);
  }
});

it.each([
  ['Zsh -eb', '-S ./zsh -eb', '-S zsh -eb', 'zsh', ['errexit', 'notify']],
  ['ksh93 +c', '-S ./ksh -eu +c', '-S ksh -eu +c', 'bash', ['errexit', 'nounset']],
  ['mksh +c', '-S ./mksh -eu +c', '-S mksh -eu +c', 'bash', ['errexit', 'nounset']],
  ['ksh93 +cu', '-S ./ksh -eu +cu', '-S ksh -eu +cu', 'bash', ['errexit', 'nounset']],
  ['mksh +cu', '-S ./mksh -eu +cu', '-S mksh -eu +cu', 'bash', ['errexit', 'nounset']],
  ['ksh93 +-rc', '-S ./ksh -eu +-rc', '-S ksh -eu +-rc', 'bash', ['errexit', 'nounset']],
  ['Bash -t', '--split-s=/bin/bash -eu -t', '-S /bin/bash -eu -t', 'bash', ['errexit', 'nounset']],
  ['sh nolog', '--split-s=./sh -euo nolog', '-S ./sh -euo nolog', 'posix', ['errexit', 'nounset']],
  ['dash -m', '-S ./dash -m', '-S dash -m', 'posix', ['monitor']],
  ['Bash -m', '-S ./bash -m', '-S bash -m', 'bash', ['monitor']],
  ['Zsh -m', '-S ./zsh -m', '-S zsh -m', 'zsh', ['monitor']],
] as const)(
  '%s keeps credit from the canonical -S spelling',
  (_name, argument, canonical, dialect, options) => {
    const header = (value: string): string => '#!/usr/bin/env ' + value + '\n:\n';
    expect(shebangOptionChanges(header(argument))).toEqual(shebangOptionChanges(header(canonical)));
    expectStrictShebang(argument, dialect, ':\n', true, options);
  },
);

it('withholds credit for directory and argv0 overrides in the reviewed env headers', () => {
  for (const argument of [
    '-iS -u ${X} -C. /bin/dash -eu',
    '-iS -u ${X} -C./missing-directory /bin/dash -eu',
    '-iS ' +
      Array.from({ length: 8 }, (_, i) => '-u ${X} -C' + String(i) + ' --s= ').join('') +
      '-C. /bin/dash -eu',
    '-S --argv0=sh ./zsh -euo pipefail -F',
    '--split-s=--argv0=sh ./zsh -euo pipefail -F',
    "-S -a sh -S './zsh -euo pipefail -F'",
    '-S -C other /bin/dash -eu',
    '-S --chdir=other /bin/dash -eu',
    '-S --chdi=. /bin/dash -eu',
  ]) {
    expectParsedStartupCredit('#!/usr/bin/env ' + argument, true);
  }
});

it('withholds shebang credit when GNU env changes where a relative script path points', () => {
  const argument = '-S -C other /bin/dash -eu';
  const body = DASH_STRICT_BODY;
  if (gnuEnv !== undefined) {
    const directory = mkdtempSync(join(tmpdir(), 'shebang-directory-'));
    const script = join(directory, 'script');
    try {
      mkdirSync(join(directory, 'other'));
      writeFileSync(script, `#!${gnuEnv} ${argument}\n${body}`, { mode: 0o700 });
      writeFileSync(join(directory, 'other', 'script'), "printf 'OTHER\\n'\n");
      for (const [path, stdout] of [
        ['./script', 'OTHER\n'],
        [script, 'OK\n'],
      ] as const) {
        const run = spawnSync(path, [], {
          cwd: directory,
          encoding: 'utf8',
          env: nativeEnvironment,
        });
        expect(run).toMatchObject({ status: 0, stdout });
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
  expectShebangDiagnostics(argument, body, 'posix');
  expectStrictShebang(argument, 'posix', body, false);
});

it.each(['bash', 'dash'] as const)(
  'keeps the strict prefix before an uncertain %s argument',
  (shell) => {
    for (const suffix of ['', '#comment']) {
      const argument = '-S /bin/' + shell + ' -eu ${ESLINT_SH_UNUSED_REVIEW_VAR}' + suffix;
      const run = runGnuShebang(argument, DASH_STRICT_BODY);
      if (run !== undefined) expect(run).toMatchObject({ status: 0, stdout: 'OK\n' });
      expect(readShebangInvocation('/usr/bin/env ' + argument)?.args).toEqual(['-eu', null]);
      expectStrictShebang(argument, shell === 'dash' ? 'posix' : 'bash', DASH_STRICT_BODY, true, [
        'errexit',
        'nounset',
      ]);
    }
  },
);
it('withholds startup credit when only one GNU env reading overrides argv0', () => {
  const argument = "-iS -u ${X} -ash -S 'bash -eu'";
  for (const value of [undefined, 'defined']) {
    const observed = runGnuShebang(argument, DASH_STRICT_BODY, value);
    if (observed !== undefined) expect(observed).toMatchObject({ status: 0, stdout: 'OK\n' });
  }
  expectShebangDiagnostics(argument, DASH_STRICT_BODY, 'bash');
  expectStrictShebang(argument, 'bash', DASH_STRICT_BODY, false, ['errexit', 'nounset']);
});

/** Check both lint rules against an executable fixture with GNU env 9.7 or later. */
function expectGnuShebang(
  options: string,
  status: 0 | 1 | 125,
  assignment?: { readonly value: string | undefined; readonly stdout: string },
  splitFlag = '-S',
): void {
  const shebang = `${splitFlag} ${options} bash`;
  const body = assignment === undefined ? `printf '🎉 OK\\n'\n` : `printf '<%s>\\n' "$MODE"\n`;
  const stdout = assignment?.stdout ?? (status === 0 ? '🎉 OK\n' : '');
  const run = runGnuShebang(shebang, body, assignment?.value);
  if (run !== undefined) {
    expect(run.status, run.stderr).toBe(status);
    expect(run.stdout).toBe(stdout);
  }

  expectShebangDiagnostics(shebang, body, status === 0 ? 'bash' : undefined);
}

describe('shebangShell: direct interpreter paths', () => {
  it.each(['dash', 'bash'])(
    'preserves the carriage return before an optional argument in the %s path on CRLF input',
    (shell) => {
      const source = `#!/bin/${shell}\r -e\r\nprintf '🎉 OK\\n'\n`;
      if (process.platform === 'linux') {
        const run = runShebang(source);
        expect(run.error).toMatchObject({ code: 'ENOENT' });
      }
      expectInterpreterDiagnostics(source);
    },
  );

  it('shows the carriage return that GNU env retained in the bare shell name', () => {
    const argument = 'dash\r';
    const body = "# 日本語 🎉\nprintf 'OK\\n'\n";
    const run = runGnuShebang(argument, body);
    if (run !== undefined) {
      expect(run.status).toBe(127);
      expect(run.stderr).toContain('dash\\r');
    }
    const [finding] = verifyShell('#!/usr/bin/env ' + argument + '\n' + body, {
      rules: { 'sh/require-shebang': 'error' },
    });
    expect(finding).toMatchObject({
      messageId: 'unrecognizedInterpreter',
      line: 1,
      column: 1,
      endLine: 1,
      endColumn: 20,
    });
    expect(finding.message).toContain("'#!/usr/bin/env dash\\r'");
  });

  it.each(['dash', 'bash'])(
    'rejects a bare direct %s path with a trailing carriage return',
    (shell) => {
      const source = `#!/bin/${shell}\r\nprintf '🎉 OK\\n'\n`;
      if (process.platform === 'linux') {
        const run = runShebang(source);
        expect(run.error).toMatchObject({ code: 'ENOENT' });
      }
      expectInterpreterDiagnostics(source);
    },
  );

  it('passes the trailing CR of a direct Bash flag to the option reader', () => {
    const header = '#!/bin/bash -e\r';
    expect(readShebangInvocation(header.slice(2) + '\n')?.args).toEqual(['-e\r']);
    expectParsedStartupCredit(header);
  });
});

describe('shebangShell: env spellings', () => {
  it.each([
    ['-S dash \x00"', 0],
    ['dash\x00suffix', 0],
    ['dash \x00suffix', 127],
    ['dash\t\x00suffix', 127],
    ['dash \x00', 127],
    ['-S dash "before\x00"', 125],
  ])('uses only the env argument bytes before NUL in %j', (argument, status) => {
    const body = "printf '🎉 OK\\n'\n";
    const run = runGnuShebang(argument, body);
    if (run !== undefined) {
      expect(run.status, run.stderr).toBe(status);
      expect(run.stdout).toBe(status === 0 ? '🎉 OK\n' : '');
    }
    expectShebangDiagnostics(argument, body, status === 0 ? 'posix' : undefined);
  });

  it.each(['dash \t', '-S \r dash', '-S\rdash', '-S dash\r'])(
    'recognizes dash with the physical shebang argument %j',
    (argument) => {
      const body = "printf '🎉 OK\\n'\n";
      const run = runGnuShebang(argument, body);
      if (run !== undefined) expect(run).toMatchObject({ status: 0, stdout: '🎉 OK\n' });
      expectShebangDiagnostics(argument, body, 'posix');
    },
  );

  it.each(['dash', 'bash'])(
    'rejects a bare env %s operand with a trailing carriage return',
    (shell) => {
      const argument = `${shell}\r`;
      const body = "printf '🎉 OK\\n'\n";
      const run = runGnuShebang(argument, body);
      if (run !== undefined) expect(run).toMatchObject({ status: 127, stdout: '' });
      expectShebangDiagnostics(argument, body);
    },
  );

  it('keeps a Unicode line separator inside the physical shebang argument', () => {
    const argument = '-S dash\u2028env';
    const body = "printf '🎉 OK\\n'\n";
    const run = runGnuShebang(argument, body);
    if (run !== undefined) expect(run).toMatchObject({ status: 127, stdout: '' });
    expectShebangDiagnostics(argument, body);
  });

  it.each([
    { option: 'bash ${ESLINT_SH_TEST_ENV_VALUE}#\\q', statuses: [0, 125, 125], recognized: false },
    {
      option: 'bash \r${ESLINT_SH_TEST_ENV_VALUE}#\\q',
      statuses: [0, 125, 125],
      recognized: false,
    },
    { option: 'bash ${ESLINT_SH_TEST_ENV_VALUE} #\\q', statuses: [0, 127, 127], recognized: true },
    { option: 'bash ${ESLINT_SH_TEST_ENV_VALUE}#word', statuses: [0, 127, 127], recognized: true },
    {
      option: '-a ${ESLINT_SH_TEST_ENV_VALUE}#word bash',
      statuses: [125, 0, 0],
      recognized: false,
    },
  ])('accounts for a hash after an expansion in $option', ({ option, statuses, recognized }) => {
    const argument = `-S ${option}`;
    const body = "printf '🎉 OK\\n'\n";
    for (const [index, value] of [undefined, '', 'prefix'].entries()) {
      const run = runGnuShebang(argument, body, value);
      if (run !== undefined) {
        const status = statuses[index];
        expect(run.status, run.stderr).toBe(status);
        expect(run.stdout).toBe(status === 0 ? '🎉 OK\n' : '');
      }
    }
    expectShebangDiagnostics(argument, body, recognized ? 'bash' : undefined);
  });

  it.each([
    ['env (GNU coreutils) 9.1\n', false],
    ['env (GNU coreutils) 9.7\n', true],
    ['env (uutils coreutils) 0.10.0\n', false],
  ])('selects a GNU env oracle with argv0 support for %j', (version, supported) => {
    expect(supportsGnuEnv(version)).toBe(supported);
  });

  it.each(['absolute', 'relative'])(
    'recognizes a bare %s env command path containing a space',
    (kind) => {
      const body = "printf '🎉 OK\\n'\n";
      const arg = kind === 'absolute' ? '/tmp/bash dir/bash' : './bash dir/bash';
      if (gnuEnv !== undefined) {
        const dir = mkdtempSync(join(tmpdir(), 'gnu-env-path-'));
        try {
          mkdirSync(join(dir, 'bash dir'));
          symlinkSync('/bin/bash', join(dir, 'bash dir', 'bash'));
          const interpreter = kind === 'absolute' ? join(dir, 'bash dir', 'bash') : arg;
          const script = join(dir, 'script.sh');
          writeFileSync(script, `#!${gnuEnv} ${interpreter}\n${body}`, { mode: 0o700 });
          const run = spawnSync(script, [], {
            cwd: dir,
            encoding: 'utf8',
            env: nativeEnvironment,
          });
          expect(run.status, run.stderr).toBe(0);
          expect(run.stdout).toBe('🎉 OK\n');
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      }
      expectShebangDiagnostics(arg, body, 'bash');
    },
  );

  it.each([
    '--default-signal=141',
    '--block-signal=269',
    '--default-signal=RTMIN-0',
    '--default-signal=RTMAX+0',
    '--default-signal=32 --default-signal',
  ])('recognizes the shell for GNU signal operand %s', (options) => {
    expectGnuShebang(options, 0);
  });

  it.each([
    '--ignore-signal=STOP',
    '--ignore-signal=KILL',
    '--default-signal=KILL',
    '--ignore-signal=9',
    '--default-signal=KILL --block-signal=KILL',
    '--default-signal --ignore-signal=STOP',
    '--default-signal=KILL --default-signal=',
  ])('rejects an explicit disposition that GNU env cannot install: %s', (options) => {
    expectGnuShebang(options, 125);
  });

  it.each([
    '--block-signal=KILL',
    '--default-signal',
    '--default-signal=KILL --default-signal',
    '--ignore-signal=STOP --default-signal',
  ])('recognizes the shell when GNU env can apply the signal options: %s', (options) => {
    expectGnuShebang(options, 0);
  });

  it.each(['--argv0=shell', '--argv0 shell', '-a shell', '-ashell', '-vC /tmp', '-iu PATH'])(
    'consumes the GNU env option argument in %s',
    (options) => {
      expectGnuShebang(options, 0);
    },
  );

  it.each([
    '--arg=shell',
    '--ignore-e --unset=',
    '--uns=ESLINT_SH_TEST_ENV_VALUE',
    '--chdi=/tmp',
    '--def=PIPE',
    '--ignore-s=USR1',
    '--blo=USR2',
    '--li',
    '--deb',
  ])('recognizes the shell after the unambiguous GNU long option %s', (options) => {
    expectGnuShebang(options, 0);
  });

  it.each([
    ['--split-s=bash', 0, true],
    ['--s= bash', 0, true],
    ['--split-s bash', 125, false],
    ['-S --de bash', 125, false],
    ['-S --ignore=PIPE bash', 125, false],
    ['-S --deb= bash', 125, false],
    ['-S --nu bash', 125, false],
    ['-S --v bash', 0, false],
    ['-S --h bash', 0, false],
    ['-S -- --split-s bash', 127, false],
  ])('recognizes only a shell GNU env invokes for %j (exit %i)', (argument, status, runsShell) => {
    const body = "printf '🎉 OK\\n'\n";
    const run = runGnuShebang(argument, body);
    if (run !== undefined) {
      expect(run.status, run.stderr).toBe(status);
      expect(run.stdout.includes('🎉 OK')).toBe(runsShell);
    }
    expectShebangDiagnostics(argument, body, runsShell ? 'bash' : undefined);
  });

  it.each([
    ['-i -S "-u A=B"', '-vS'],
    ['--split-string= --split-s ""', '-S'],
    ['-S "# ignore this text"', '-S'],
    ['-vS-i', '-S'],
  ])('re-splits nested GNU env options %s under %s', (options, splitFlag) => {
    expectGnuShebang(options, 0, undefined, splitFlag);
  });

  it('expands a variable during a nested split before env clears its environment', () => {
    expectGnuShebang("-i -S 'MODE=${ESLINT_SH_TEST_ENV_VALUE}'", 0, {
      value: '中🎉',
      stdout: '<中🎉>\n',
    });
  });

  it('reports a nested split whose decoded argument has an unterminated quote', () => {
    expectGnuShebang(`-S '"'`, 125);
  });

  it('withholds recognition when the nested split string depends on the environment', () => {
    const argument = '-S --split-s=${ESLINT_SH_TEST_ENV_VALUE} bash';
    const body = "printf '🎉 OK\\n'\n";
    for (const [value, status] of [
      [undefined, 0],
      ['--no-such-option', 125],
    ] as const) {
      const run = runGnuShebang(argument, body, value);
      if (run !== undefined) expect(run.status, run.stderr).toBe(status);
    }
    expectShebangDiagnostics(argument, body);
  });

  it('withholds recognition when a nested comment can introduce an earlier operand', () => {
    const argument = "-S -S '${ESLINT_SH_TEST_ENV_VALUE}#comment' bash";
    const body = "printf '🎉 OK\\n'\n";
    for (const [value, status] of [
      [undefined, 0],
      ['other', 127],
    ] as const) {
      const run = runGnuShebang(argument, body, value);
      if (run !== undefined) expect(run.status, run.stderr).toBe(status);
    }
    expectShebangDiagnostics(argument, body);
  });

  it('recognizes dash when either reading of a nested comment leaves the same command and flags', () => {
    const argument = "-S -S '-- ${X}#comment=yes' /bin/dash -eu";
    for (const value of [undefined, '', '-u', 'PATH=/none']) {
      const run = runGnuShebang(argument, DASH_STRICT_BODY, value);
      if (run !== undefined) expect(run).toMatchObject({ status: 0, stdout: 'OK\n' });
    }
    expectShebangDiagnostics(argument, DASH_STRICT_BODY, 'posix');
    expectStrictShebang(argument, 'posix', DASH_STRICT_BODY, true);
  });

  it.each(['-S -u "${X}"', '--split-s=-S \'-u "${X}"\''])(
    'withholds dash recognition and strict flags when the unset operand in %s can be invalid',
    (options) => {
      const argument = options + ' /bin/dash -eu';
      for (const [value, status] of [
        [undefined, 125],
        ['', 125],
        ['A=B', 125],
        ['A', 0],
      ] as const) {
        const run = runGnuShebang(argument, DASH_STRICT_BODY, value);
        if (run !== undefined)
          expect(run).toMatchObject({ status, stdout: status === 0 ? 'OK\n' : '' });
      }
      expectShebangDiagnostics(argument, DASH_STRICT_BODY);
      expectStrictShebang(argument, 'posix', DASH_STRICT_BODY, false);
    },
  );

  it.each(['--unset=A${X}', '-uA${X}'])(
    'accounts for an equals from an expansion even when %s has a nonempty name prefix',
    (option) => {
      for (const [ignore, affected] of [
        ['', true],
        ['-i ', false],
      ] as const) {
        const argument = '-S ' + ignore + option + ' /bin/dash -eu';
        for (const [value, status] of [
          ['B', 0],
          ['=B', affected ? 125 : 0],
        ] as const) {
          const run = runGnuShebang(argument, DASH_STRICT_BODY, value);
          if (run !== undefined)
            expect(run).toMatchObject({ status, stdout: status === 0 ? 'OK\n' : '' });
        }
        expectShebangDiagnostics(argument, DASH_STRICT_BODY, affected ? undefined : 'posix');
        expectStrictShebang(argument, 'posix', DASH_STRICT_BODY, !affected);
      }
    },
  );

  it('merges equivalent env states after repeated nested splits', () => {
    const repeated = '-a ${X} -i --s= ';
    const argument = (count: number): string => '-iS ' + repeated.repeat(count) + '-ax dash';
    const body = "printf 'OK\\n'\n";
    for (const value of [undefined, 'set']) {
      const run = runGnuShebang(argument(14), body, value);
      if (run !== undefined) expect(run).toMatchObject({ status: 0, stdout: 'OK\n' });
    }
    expectShebangDiagnostics(argument(14), body, 'posix');
    // Bound argument and state key creation for a lint-only header beyond the
    // kernel limit. Abort inside the reader before a regression can fan out.
    const repetitions = 128;
    expectBoundedEnvReading(argument(repetitions), 32 * repetitions, 'dash');
  }, 10_000);

  it('recognizes kernel-sized shebangs with repeated attached splits', () => {
    const argument = (count: number): string => '-S'.repeat(count) + ' /bin/dash -eu';
    for (const count of [8, 100]) {
      const native = runGnuShebang(argument(count), DASH_STRICT_BODY);
      if (native !== undefined) expect(native).toMatchObject({ status: 0, stdout: 'OK\n' });
      expectShebangDiagnostics(argument(count), DASH_STRICT_BODY, 'posix');
      expectStrictShebang(argument(count), 'posix', DASH_STRICT_BODY, true);
    }
  });

  it.each([' sh', ' /bin/dash -eu'])(
    'recognizes maximal attached split nesting at 256 bytes with the suffix %j',
    (suffix) => {
      const body = suffix.endsWith('-eu') ? DASH_STRICT_BODY : "printf 'OK\\n'\n";
      function atKernelLimit(env: string): string {
        const available = 256 - Buffer.byteLength(`#!${env} ${suffix}\n`);
        return '-S'.repeat(Math.floor(available / 2)) + ' '.repeat(available % 2) + suffix;
      }
      if (gnuEnv !== undefined) {
        const argument = atKernelLimit(gnuEnv);
        expect(Buffer.byteLength(`#!${gnuEnv} ${argument}\n`)).toBe(256);
        expect(runGnuShebang(argument, body)).toMatchObject({ status: 0, stdout: 'OK\n' });
      }
      const argument = atKernelLimit('/usr/bin/env');
      expect(Buffer.byteLength(`#!/usr/bin/env ${argument}\n`)).toBe(256);
      expectShebangDiagnostics(argument, body, 'posix');
      if (suffix.endsWith('-eu')) expectStrictShebang(argument, 'posix', body, true);
    },
  );

  it.each([8_192, 12_288, 16_384])(
    'bounds work on %i attached splits by the argument length',
    (count) => {
      const argument = '-S'.repeat(count) + ' /bin/dash -eu';
      const spy = vi.spyOn(EnvReadBudget.prototype, 'charge');
      let work = 0;
      let shell: string | undefined;
      try {
        shell = shebangShell('/usr/bin/env ' + argument);
        expect(spy.mock.results.at(-1)?.type).toBe('throw');
        work = spy.mock.calls.slice(0, -1).reduce((total, [units]) => total + units, 0);
      } finally {
        spy.mockRestore();
      }
      expect(shell).toBeUndefined();
      expect(work).toBeGreaterThan(argument.length);
      expect(work).toBeLessThanOrEqual(64 * argument.length);
      expect(shebangShell('/usr/bin/env -S ' + '--s= '.repeat(count) + '/bin/dash -eu')).toBe(
        'dash',
      );
    },
  );

  it('merges distinct directory choices before a final directory override', () => {
    const argument = (count: number): string =>
      '-iS ' +
      Array.from({ length: count }, (_, index) => '-u ${X} -C' + String(index) + ' --s= ').join(
        '',
      ) +
      '-C. /bin/dash -eu';
    for (const value of [undefined, '', 'A=B']) {
      const run = runGnuShebang(argument(8), DASH_STRICT_BODY, value);
      if (run !== undefined) expect(run).toMatchObject({ status: 0, stdout: 'OK\n' });
    }
    expectShebangDiagnostics(argument(8), DASH_STRICT_BODY, 'posix');
    expectStrictShebang(argument(8), 'posix', DASH_STRICT_BODY, false);
    const repetitions = 128;
    expectBoundedEnvReading(argument(repetitions), 48 * repetitions, 'dash');
  }, 10_000);

  it('shares the trailing arguments of distinct conditional split readings', () => {
    const argument = (count: number, dynamic: boolean): string =>
      '-S ' +
      Array.from({ length: count }, (_, index) => {
        const name = 'X' + String(index);
        const value = dynamic ? '${' + name + '}' : name;
        return "-S '-a " + value + "#x /bin/dash' ";
      }).join('') +
      '/bin/dash';
    const run = runGnuShebang(argument(8, true), "printf 'OK\\n'\n");
    if (run !== undefined) expect(run).toMatchObject({ status: 0, stdout: 'OK\n' });

    // Count entries appended to work lists and argv arrays. An eager argv
    // copy for each completed reading exhausts this budget before returning.
    const entries = (header: string, budget: number): number => {
      let count = 0;
      const push = Array.prototype.push;
      Array.prototype.push = function (this: unknown[], ...items: unknown[]): number {
        count += items.length;
        if (count > budget) throw new Error('GNU env reader exceeded its argument entry budget');
        return push.apply(this, items);
      };
      let invocation;
      try {
        invocation = readShebangInvocation('/usr/bin/env ' + header);
      } finally {
        Array.prototype.push = push;
      }
      expect(invocation?.shell).toBe('dash');
      return count;
    };
    const repetitions = 2_048;
    const control = entries(argument(repetitions, false), 32 * repetitions);
    const branching = entries(argument(repetitions, true), 4 * control);
    expect(branching).toBeLessThanOrEqual(4 * control);
  }, 10_000);

  it('merges a conditional change to the current directory with the unchanged directory', () => {
    const argument = '-iS -u ${X} -C. /bin/dash -eu';
    for (const value of [undefined, '', 'A=B', '-C', '中🎉']) {
      const run = runGnuShebang(argument, DASH_STRICT_BODY, value);
      if (run !== undefined) expect(run).toMatchObject({ status: 0, stdout: 'OK\n' });
    }
    expectShebangDiagnostics(argument, DASH_STRICT_BODY, 'posix');
    expectStrictShebang(argument, 'posix', DASH_STRICT_BODY, false);
  });

  it('withholds recognition when an invalid directory choice reaches execution', () => {
    const argument = '-iS -u ${X} -C./missing-directory /bin/dash -eu';
    for (const [value, status] of [
      [undefined, 0],
      ['set', 125],
    ] as const) {
      const run = runGnuShebang(argument, DASH_STRICT_BODY, value);
      if (run !== undefined)
        expect(run).toMatchObject({ status, stdout: status === 0 ? 'OK\n' : '' });
    }
    expectShebangDiagnostics(argument, DASH_STRICT_BODY);
    expectStrictShebang(argument, 'posix', DASH_STRICT_BODY, false);
  });

  it.each([
    ['\v', '\\v'],
    ['\f', '\\f'],
    ['\u00a0', '\\u00a0'],
    ['\u0085', '\\u0085'],
    [' \t\x00suffix', '\\x20\\t'],
  ])(
    'shows the literal trailing whitespace in an invalid env interpreter %j',
    (suffix, escaped) => {
      const argument = 'dash' + suffix;
      const run = runGnuShebang(argument, DASH_STRICT_BODY);
      if (run !== undefined) expect(run).toMatchObject({ status: 127, stdout: '' });
      const [finding] = verifyShell('#!/usr/bin/env ' + argument + '\n' + DASH_STRICT_BODY, {
        rules: { 'sh/require-shebang': 'error' },
      });
      expect(finding.messageId).toBe('unrecognizedInterpreter');
      expect(finding.message).toContain("'#!/usr/bin/env dash" + escaped + "'");
    },
  );

  it('skips an assignment with an empty name before the shell', () => {
    expectGnuShebang('=yes', 0);
  });

  it.each(['--', 'MODE=first'])(
    'skips an expansion-only assignment name once %s ends option parsing',
    (terminator) => {
      for (const value of [undefined, '', 'NAME', '-u', '中🎉']) {
        expectGnuShebang(`${terminator} \${ESLINT_SH_TEST_ENV_VALUE}=yes`, 0, {
          value,
          stdout: terminator === '--' ? '<>\n' : '<first>\n',
        });
      }
    },
  );

  it('withholds recognition when an expansion-only name can become an env option', () => {
    const argument = '-S ${ESLINT_SH_TEST_ENV_VALUE}=yes dash';
    const body = "printf '🎉 OK\\n'\n";
    for (const [value, status] of [
      [undefined, 0],
      ['', 0],
      ['NAME', 0],
      ['-u', 125],
    ] as const) {
      const run = runGnuShebang(argument, body, value);
      if (run !== undefined) expect(run.status, run.stderr).toBe(status);
    }
    expectShebangDiagnostics(argument, body);
  });

  it.each([
    ['-S bash\r-e\r-o\rpipefail', 0],
    ['-S bash -e -o pipefail\r', 0],
    ['--split-s=-S "-S bash\r-e" -o pipefail', 0],
    ['-S -a other =yes "bash" -e\\_-o pipefail', 0],
    ['-S bash "-e\r" -o pipefail', 1],
    ['-S --fake bash -e -o pipefail', 125],
  ])('reads strict-mode options from the actual shell argv in %j', (argument, status) => {
    const body = "case $- in *e*) shopt -qo pipefail && printf '🎉 OK\\n';; esac\n";
    const run = runGnuShebang(argument, body);
    if (run !== undefined) {
      expect(run.status, run.stderr).toBe(status);
      expect(run.stdout).toBe(status === 0 ? '🎉 OK\n' : '');
    }
    expect(
      verifyShell(`#!/usr/bin/env ${argument}\n${body}`, {
        settings: { sh: { strictModePrologue: { allowShebangOnly: true } } },
        rules: {
          'sh/require-strict-mode': ['error', { requiredOptions: ['errexit', 'pipefail'] }],
        },
      }).map((message) => message.messageId),
    ).toEqual(status === 0 && !argument.startsWith('-S -a ') ? [] : ['missingStrictMode']);
  });

  it.each([undefined, '-C /tmp', 'a=b # with spaces'])(
    'skips an assignment with a fixed prefix and expansion value %s',
    (value) => {
      expectGnuShebang('-- MODE=${ESLINT_SH_TEST_ENV_VALUE}', 0, {
        value,
        stdout: `<${value ?? ''}>\n`,
      });
    },
  );

  it('skips a fixed assignment before the command without an option terminator', () => {
    expectGnuShebang('MODE="${ESLINT_SH_TEST_ENV_VALUE}"', 0, { value: '🎉', stdout: '<🎉>\n' });
  });

  it('recognizes that -i before -S disables unsetting', () => {
    expectGnuShebang('-u A=B', 0, undefined, '-iS');
  });

  it.each(['-C ""', '-u ""', '-u A=B', '-C /tmp -C ""', '-P /tmp'])(
    'rejects an unusable GNU env option sequence: %s',
    (options) => {
      expectGnuShebang(options, 125);
    },
  );

  it.each(['-C "" -C /tmp', '-u A=B -i', '-u "" -- -'])(
    'recognizes the shell when later GNU env options make %s usable',
    (options) => {
      expectGnuShebang(options, 0);
    },
  );

  it.each([
    '--argv0=shell -u A${ESLINT_SH_TEST_ENV_VALUE}=B',
    '-u A${ESLINT_SH_TEST_ENV_VALUE}=B',
    '--unset=A${ESLINT_SH_TEST_ENV_VALUE}=B',
  ])('rejects a literal equals after an expansion in %s', (options) => {
    expectGnuShebang(options, 125);
  });

  it('skips invalid expanded unset operands when env starts with an empty environment', () => {
    expectGnuShebang('-u A${ESLINT_SH_TEST_ENV_VALUE}=B -i', 0);
  });

  it.each(['-u ${ESLINT_SH_TEST_ENV_VALUE} -i', '-i -u ${ESLINT_SH_TEST_ENV_VALUE} --'])(
    'recognizes dash whether the option argument disappears or stays in %s',
    (options) => {
      const argument = `-S ${options} /bin/dash`;
      const body = "printf '🎉 OK\\n'\n";
      for (const value of [undefined, '', 'NAME', 'X=yes', '-C', '中🎉']) {
        const run = runGnuShebang(argument, body, value);
        if (run !== undefined) {
          expect(run).toMatchObject({ status: 0, stdout: '🎉 OK\n' });
        }
      }
      expectShebangDiagnostics(argument, body, 'posix');
    },
  );

  it.each([
    ['-C ${ESLINT_SH_TEST_ENV_VALUE}', '/tmp', [125, 125, 0]],
    ['-u ${ESLINT_SH_TEST_ENV_VALUE} --', 'X=yes', [0, 125, 125]],
  ])(
    'withholds recognition when a disappearing argument can make %s fail',
    (options, value, statuses) => {
      const argument = `-S ${options} /bin/dash`;
      const body = "printf '🎉 OK\\n'\n";
      for (const [index, operand] of [undefined, '', value].entries()) {
        const run = runGnuShebang(argument, body, operand);
        if (run !== undefined) {
          const status = statuses[index];
          expect(run.status, run.stderr).toBe(status);
          expect(run.stdout).toBe(status === 0 ? '🎉 OK\n' : '');
        }
      }
      expectShebangDiagnostics(argument, body);
    },
  );

  it('withholds recognition when a disappearing argument selects a different executable', () => {
    const argument = '-vS -a ${ESLINT_SH_TEST_ENV_VALUE} /bin/bash /bin/dash';
    const body = "printf '🎉 OK\\n'\n";
    for (const [value, command] of [
      [undefined, '/bin/dash'],
      ['', '/bin/bash'],
    ] as const) {
      const run = runGnuShebang(argument, body, value);
      if (run !== undefined) expect(run.stderr).toContain(`executing: ${command}\n`);
    }
    expectShebangDiagnostics(argument, body);
  });

  it.each([
    '--argv0=shell${ESLINT_SH_TEST_ENV_VALUE}',
    '--argv0=${ESLINT_SH_TEST_ENV_VALUE}',
    '-ashell${ESLINT_SH_TEST_ENV_VALUE}',
    '-a${ESLINT_SH_TEST_ENV_VALUE}shell',
    '--chdir=/tmp${ESLINT_SH_TEST_ENV_VALUE}',
  ])('recognizes Bash after an expansion confined to the attached value in %s', (options) => {
    expectGnuShebang(options, 0);
  });

  it('withholds recognition if an empty short-option suffix shifts the command', () => {
    expectGnuShebang('-a${ESLINT_SH_TEST_ENV_VALUE} bash /bin/false', 1);
  });

  it('recognizes Bash when an expansion precedes the literal assignment separator', () => {
    expectGnuShebang('MODE${ESLINT_SH_TEST_ENV_VALUE}=yes', 0, {
      value: undefined,
      stdout: '<yes>\n',
    });
  });

  it('rejects an expansion that can alter option parsing before an assignment separator', () => {
    expectGnuShebang('${ESLINT_SH_TEST_ENV_VALUE}MODE=yes', 125, {
      value: '-u',
      stdout: '',
    });
  });

  it.each([
    ['-vS bash', 'clustered verbose and split-string options'],
    ['-S "bash" -e', 'quoted command'],
    ['-S MODE="a b" bash', 'quoted assignment'],
    ['-S bash\\_-e', 'escaped argument separator'],
    ['-S bash # comment', 'split-string comment'],
    ['-S --default-signal=PIPE bash', 'GNU env signal reset'],
    ['-S --default-signal= bash', 'an empty signal list'],
    ['-S --ignore-signal=sigpipe bash', 'a case-insensitive signal name'],
    ['-S --block-signal=13,INT bash', 'a list of signal names and numbers'],
    ['-S --default-signal=RTMIN+1 bash', 'a real-time signal'],
    ['-S -C "/tmp${ESLINT_SH_TEST_UNSET_ENV_OPTION}" bash', 'a guaranteed env option argument'],
    [
      '-S -C /tmp${ESLINT_SH_TEST_UNSET_ENV_OPTION} bash',
      'a literal prefix in an env option argument',
    ],
    ['-S bash -c "printf OK" "${UNSET_ARG}"', 'interpreter argument with an expansion'],
  ])('accepts env %s with %s in both shebang rules', (argument) => {
    const text = `#!/usr/bin/env ${argument}\nprintf OK\n`;
    if (gnuEnv !== undefined) {
      const run = spawnSync(gnuEnv, [argument, '-c', 'printf OK'], {
        encoding: 'utf8',
        env: nativeEnvironment,
      });
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toBe('OK');
    }
    expect(
      verifyShell(text, {
        languageOptions: { dialect: 'posix' },
        rules: { 'sh/require-shebang': 'error', 'sh/shebang-matches-dialect': 'error' },
      }).map((message) => message.messageId),
    ).toEqual(['bashShebangPosixDialect']);
  });

  it('rejects an invalid env option before a recognized shell in both shebang rules', () => {
    const argument = '-S --not-an-env-option bash';
    if (gnuEnv !== undefined) {
      const run = spawnSync(gnuEnv, [argument, '-c', 'printf OK'], {
        encoding: 'utf8',
        env: nativeEnvironment,
      });
      expect(run.status).toBe(125);
      expect(run.stdout).toBe('');
    }
    expect(
      verifyShell(`#!/usr/bin/env ${argument}\nprintf OK\n`, {
        languageOptions: { dialect: 'posix' },
        rules: { 'sh/require-shebang': 'error', 'sh/shebang-matches-dialect': 'error' },
      }).map((message) => message.messageId),
    ).toEqual(['unrecognizedInterpreter']);
  });

  it.each([
    [
      '-S -C ${ESLINT_SH_TEST_UNSET_ENV_OPTION}',
      'an expansion that can disappear before the interpreter',
    ],
    ['-S --ignore-signal=NO_SUCH_SIGNAL', 'an unknown signal name'],
    ['-S --default-signal=999', 'an out-of-range signal number'],
    ['-S --block-signal=PIPE,NO_SUCH_SIGNAL', 'an invalid entry in a signal list'],
  ])('rejects env %s with %s in both shebang rules', (options) => {
    const argument = `${options} bash`;
    if (gnuEnv !== undefined) {
      const run = spawnSync(gnuEnv, [argument, '-c', 'printf OK'], {
        encoding: 'utf8',
        env: nativeEnvironment,
      });
      expect(run.status, run.stderr).toBe(125);
      expect(run.stdout).toBe('');
    }
    for (const dialect of ['bash', 'posix'] as const) {
      expect(
        verifyShell(`#!/usr/bin/env ${argument}\nprintf OK\n`, {
          languageOptions: { dialect },
          rules: { 'sh/require-shebang': 'error', 'sh/shebang-matches-dialect': 'error' },
        }).map((message) => message.messageId),
      ).toEqual(['unrecognizedInterpreter']);
    }
  });
  it('takes the word after -- as the command, even when it starts with a dash', () => {
    expect(shebangShell('/usr/bin/env -S -- -bash')).toBe('-bash');
  });

  it('reads the command from an attached --split-string= value', () => {
    expect(shebangShell('/usr/bin/env --split-string=bash -e')).toBe('bash');
  });

  it('reads the command from the next word when --split-string= is empty', () => {
    expect(shebangShell('/usr/bin/env --split-string= bash -e')).toBe('bash');
  });

  it('treats a run of spaces as one separator', () => {
    expect(shebangShell('/usr/bin/env  bash')).toBe('bash');
  });

  it('skips NAME=value assignments that follow --, as GNU env applies them', () => {
    expect(shebangShell('/usr/bin/env -S -- FOO=1 BAR=2 bash')).toBe('bash');
  });

  it('names no command when only assignments follow --', () => {
    expect(shebangShell('/usr/bin/env -S -- FOO=1')).toBeUndefined();
  });

  it('lets sh/require-shebang accept `#!/usr/bin/env -S -- FOO=1 bash`', () => {
    const messages = verifyShell('#!/usr/bin/env -S -- FOO=1 bash\necho hi\n', {
      rules: { 'sh/require-shebang': 'error' },
    });
    expect(messages).toEqual([]);
  });
});
