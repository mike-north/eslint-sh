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
import {
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  EnvReadBudget,
  readShebangInvocation,
  shebangShell,
} from '../src/rules/shebang-interpreter.js';
import {
  applySetOptionChanges,
  parseSetArguments,
  shebangOptionChanges,
} from '../src/rules/set-options.js';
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
const shellFixtureDirectory = process.env.ESLINT_SH_TEST_SHELL_FIXTURES;

function runShebang(source: string, value?: string, shellForSh?: 'bash' | 'dash') {
  const dir = mkdtempSync(join(tmpdir(), 'native-shebang-'));
  const script = join(dir, 'script.sh');
  try {
    if (shellForSh !== undefined) symlinkSync('/bin/' + shellForSh, join(dir, 'sh'));
    writeFileSync(script, source, { mode: 0o700 });
    return spawnSync(script, [], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        PATH: shellForSh === undefined ? '/usr/bin:/bin' : dir + ':/usr/bin:/bin',
        LC_ALL: 'C',
        ESLINT_SH_TEST_ENV_VALUE: value,
        X: value,
      },
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function runGnuShebang(
  argument: string,
  body: string,
  value?: string,
  shellForSh?: 'bash' | 'dash',
) {
  if (gnuEnv === undefined) return undefined;
  return runShebang(`#!${gnuEnv} ${argument}\n${body}`, value, shellForSh);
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

const BASH_STRICT_BODY = "case $- in *u*e*|*e*u*) shopt -qo pipefail && printf 'OK\\n';; esac\n";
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
  dialect: 'bash' | 'posix',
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

interface DifferentialHeader {
  readonly argument: string;
  readonly readsStdin: boolean;
}

function differentialArguments(shell: 'bash' | 'dash' | 'sh'): DifferentialHeader[] {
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
    '-eu -c "printf command"',
    '-eu -s',
    shell === 'sh' ? '-euB -c ":"' : '-euB',
  ];
  const startup =
    shell === 'bash'
      ? [
          '--posix -eu',
          '-e -O extglob -u',
          '-eu -O unknown_shopt',
          '-eu --posix',
          '--rcfile "${X}" -eu',
          '-eu -opipefail',
          '-eou pipefail',
        ]
      : shell === 'dash'
        ? ['-euI', '-eu -o noclobber', '-eu -s +s', '-eu -o posix']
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
    ...forms.flatMap((form) =>
      common.map((flags) => ({
        argument: form((command + ' ' + flags).trimEnd()),
        readsStdin: flags.endsWith(' -s'),
      })),
    ),
    ...startup.map((flags) => ({
      argument: '--split-s=' + command + ' ' + flags,
      readsStdin: flags.endsWith(' -s'),
    })),
    ...otherHeaders.map((argument) => ({ argument, readsStdin: false })),
  ];
}

it.skipIf(gnuEnv === undefined)(
  'matches native interpreter selection and strict-mode credit for generated GNU env shebangs',
  () => {
    if (gnuEnv === undefined) return;
    const root = mkdtempSync(join(tmpdir(), 'gnu-shebang-differential-'));
    const script = join(root, 'script.sh');
    const stdinScript = join(root, 'stdin.sh');
    const body =
      'case "${BASH_VERSION-}" in "") shell=dash;; *) shell=bash;; esac\n' +
      'case $- in *e*) e=1;; *) e=0;; esac\n' +
      'case $- in *u*) u=1;; *) u=0;; esac\n' +
      'printf \'body:%s:%s:%s\\n\' "$shell" "$e" "$u"\n';
    try {
      writeFileSync(stdinScript, "printf 'stdin'\n");
      // Record the selected executable before forwarding the original arguments
      // to the real shell. It can reject the flags or choose a different input.
      for (const shell of ['bash', 'dash', 'sh'] as const) {
        const executable = shell === 'sh' ? 'dash' : shell;
        const wrapper =
          "#!/bin/dash\nprintf 'selected:" +
          executable +
          "\\n' >&2\nexec /bin/" +
          executable +
          ' "$@"\n';
        writeFileSync(join(root, shell), wrapper, { mode: 0o700 });
      }
      const headers = (['bash', 'dash', 'sh'] as const).flatMap(differentialArguments);
      for (const { argument, readsStdin } of headers) {
        writeFileSync(script, '#!' + gnuEnv + ' ' + argument + '\n' + body, { mode: 0o700 });
        // Only stdin cases get an input descriptor. Reading a file avoids a pipe write
        // to a child that rejects its arguments or exits before reading stdin.
        const stdin = readsStdin ? openSync(stdinScript, 'r') : 'ignore';
        let run;
        try {
          run = spawnSync(script, [], {
            cwd: root,
            encoding: 'utf8',
            env: nativeEnvironment,
            stdio: [stdin, 'pipe', 'pipe'],
            timeout: 2_000,
          });
        } finally {
          if (typeof stdin === 'number') closeSync(stdin);
        }
        expect(run.error, argument).toBeUndefined();
        expect(run.signal, argument).toBeNull();
        expect([0, 1, 2, 125, 127], argument).toContain(run.status);
        const selected = /^selected:(bash|dash)$/mu.exec(run.stderr)?.[1];
        const observed = /^body:(bash|dash):([01]):([01])\n$/u.exec(run.stdout);
        if (readsStdin) expect(run.stdout, argument).toBe('stdin');
        if (observed === null) {
          expect(['', 'command', 'stdin'], argument).toContain(run.stdout);
        } else {
          expect(run.status, argument).toBe(0);
          expect(observed[1], argument).toBe(selected);
        }
        const dialect = selected === 'dash' ? 'posix' : 'bash';
        expectShebangDiagnostics(argument, body, selected === undefined ? undefined : dialect);
        expectStrictShebang(argument, dialect, body, observed?.[2] === '1', ['errexit']);
        expectStrictShebang(argument, dialect, body, observed?.[3] === '1', ['nounset']);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
  30_000,
);

const startupShells = ['bash', 'dash', 'ksh', 'mksh', 'zsh'] as const;
type NativeStartupShell = (typeof startupShells)[number];

function startupExecutable(shell: NativeStartupShell): string | undefined {
  if (shell === 'bash' || shell === 'dash') return '/bin/' + shell;
  if (shellFixtureDirectory === undefined) return undefined;
  return join(shellFixtureDirectory, shell === 'ksh' ? 'ksh93' : shell);
}
// The columns follow startupShells. An empty field means this file's body did
// not run. The other fields describe options observed in the running body.
const startupSpellings = [
  ['-eu -opipefail', '', '', 'euP', 'euP', 'euP'],
  ['-eu -onoclobber', '', '', 'euC', 'euC', 'euC'],
  ['-euopipefail', '', '', 'euP', 'euP', 'euP'],
  ['-eopipefail -u', '', '', 'euP', 'euP', 'euP'],
  ['-eou pipefail', 'euP', 'euP', '', '', ''],
  ['-euo pipefail', 'euP', 'euP', 'euP', 'euP', 'euP'],
  ['-euo pipefail +opipefail', '', '', 'eu', 'eu', 'eu'],
  ['-euC +onoclobber', '', '', 'eu', 'eu', 'eu'],
  ['-eu --pipefail', '', '', 'euP', '', 'euP'],
  ['-eu +-clobber', '', '', '', '', 'euC'],
  ['-eu +-noclobber', '', '', 'euC', '', 'eu'],
  ['-eu +-e', '', '', 'u', '', ''],
  ['-eu +--u', '', '', 'e', '', ''],
  ['-eu ++clobber', '', '', '', '', ''],
  ['-eu -+clobber', '', '', '', '', ''],
  ['-eu +- +u', '', '', 'e', '', ''],
  ['-eu ++', '', '', 'eu', '', ''],
  ['-eu +v-', '', '', 'eu', '', 'eu'],
  ['-eu +v- +u', '', '', 'e', '', ''],
  ['-eu +v- /dev/null', '', '', '', '', ''],
  ['-eu -opipefail /dev/null', '', '', '', '', ''],
  ['-eu -opipefail -s', '', '', '', '', ''],
  ['-eu -opipefail -c ":"', '', '', '', '', ''],
  ['-eu -ostdin', '', '', '', '', ''],
] as const;

it.each(startupShells)(
  'matches %s startup flags for attached, separated, and signed named options',
  (shell) => {
    const executable = startupExecutable(shell);
    const root = mkdtempSync(join(tmpdir(), 'native-startup-options-'));
    const script = join(root, 'script.sh');
    // Print only the option state witnessed in this file.
    const body =
      "printf 'body:'\n" +
      'case $- in *e*) printf e;; esac\n' +
      'case $- in *u*) printf u;; esac\n' +
      'case $- in *C*) printf C;; esac\n' +
      (shell === 'bash' || shell === 'dash'
        ? 'set -o | awk \'$1 == "pipefail" && $2 == "on" { printf "P" }\'\n'
        : 'if [[ -o pipefail ]]; then printf P; fi\n');
    try {
      if (gnuEnv !== undefined && executable !== undefined) {
        symlinkSync(executable, join(root, shell));
      }
      for (const [flags, ...states] of startupSpellings) {
        const argument = `-S ./${shell} ${flags}`;
        const expected = states[startupShells.indexOf(shell)];
        let observed: string = expected;
        if (gnuEnv !== undefined && executable !== undefined) {
          writeFileSync(script, `#!${gnuEnv} ${argument}\n${body}`, { mode: 0o700 });
          const run = spawnSync(script, [], {
            cwd: root,
            encoding: 'utf8',
            env: nativeEnvironment,
            stdio: ['ignore', 'pipe', 'pipe'],
            timeout: 2_000,
          });
          expect(run.error, argument).toBeUndefined();
          expect(run.signal, argument).toBeNull();
          const output = expected === '' ? '' : 'body:' + expected;
          expect(run.stdout, argument).toBe(output);
          if (output !== '') expect(run.status, argument).toBe(0);
          observed = run.stdout.slice('body:'.length);
        }
        expect(shebangShell('/usr/bin/env ' + argument)).toBe(shell);
        for (const [flag, option] of [
          ['e', 'errexit'],
          ['u', 'nounset'],
          ['C', 'noclobber'],
          ['P', 'pipefail'],
        ]) {
          expectStrictShebang(
            argument,
            shell === 'dash' ? 'posix' : 'bash',
            body,
            observed.includes(flag),
            [option],
          );
        }
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
  10_000,
);

const startupOracleBody =
  "{ printf 'body\\n'; set -o | awk " +
  '\'{for (i=1;i<NF;i++) if ($(i+1)=="on" || $(i+1)=="off") print $i,$(i+1)}\'; }\n';

function observedStartupOptions(
  env: string,
  argument: string,
  executable: string,
  name: string,
  directory: string,
): ReadonlySet<string> {
  const script = join(directory, 'script');
  symlinkSync(executable, join(directory, name));
  writeFileSync(script, `#!${env} ${argument}\n${startupOracleBody}`, { mode: 0o700 });
  const native = spawnSync(script, [], {
    cwd: directory,
    encoding: 'utf8',
    env: nativeEnvironment,
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 2_000,
  });
  expect(native.error, argument).toBeUndefined();
  expect(native.signal, argument).toBeNull();
  if (!native.stdout.startsWith('body\n')) return new Set();
  const on = new Set<string>();
  const inverse = new Map([
    ['clobber', 'noclobber'],
    ['glob', 'noglob'],
    ['unset', 'nounset'],
    ['ignorebraces', 'braceexpand'],
    ['nobanghist', 'histexpand'],
    ['nohashcmds', 'hashall'],
    ['nonotify', 'notify'],
  ]);
  const names = new Map([
    ['banghist', 'histexpand'],
    ['chaselinks', 'physical'],
    ['hashcmds', 'hashall'],
    ['interactivecomments', 'interactive-comments'],
    ['singlecommand', 'onecmd'],
    ['trackall', 'hashall'],
  ]);
  for (const line of native.stdout.split('\n').slice(1)) {
    const [option, state] = line.split(' ');
    const inverted = inverse.get(option);
    if (inverted !== undefined && state === 'off') on.add(inverted);
    if (state === 'on') on.add(names.get(option) ?? option);
  }
  return on;
}

const startupRegressions = [
  [
    'argv0 changes Zsh emulation',
    'zsh',
    '-S --argv0=sh ./zsh -euo pipefail -F',
    'errexit nounset pipefail',
    false,
  ],
  [
    'argv0 with an abbreviated split changes Zsh emulation',
    'zsh',
    '--split-s=--argv0=sh ./zsh -euo pipefail -F',
    'errexit nounset pipefail',
    false,
  ],
  [
    'argv0 survives a nested split',
    'zsh',
    "-S -a sh -S './zsh -euo pipefail -F'",
    'errexit nounset pipefail',
    false,
  ],
  [
    'ksh93 rejects a double-negated long option',
    'ksh',
    '-S ./ksh --no-noglob -euo pipefail',
    'errexit nounset pipefail',
    false,
  ],
  [
    'ksh93 rejects a double-negated separate name',
    'ksh',
    '-S ./ksh -o no-noclobber -eu',
    'errexit nounset',
    false,
  ],
  [
    'ksh93 rejection of a double-negated name blocks a legacy strict prefix',
    'ksh',
    '-S ./ksh -eu -o no-noglob',
    'errexit nounset',
    false,
  ],
  [
    'Bash cannot reverse a restricted short option',
    'bash',
    '-S ./bash -r +r -eu',
    'errexit nounset',
    false,
  ],
  [
    'Bash cannot reverse a restricted long option',
    'bash',
    '-S ./bash --restricted -eu +r',
    'errexit nounset',
    false,
  ],
  [
    'Bash restriction reversal blocks a legacy strict prefix',
    'bash',
    '-S ./bash -eu -r +r',
    'errexit nounset',
    false,
  ],
  [
    'sh keeps common pipefail and strict flags',
    'sh',
    '-S ./sh -euo pipefail',
    'errexit nounset pipefail',
    true,
  ],
  ['sh keeps common flags around privileged mode', 'sh', '-S ./sh -epu', 'errexit nounset', true],
  [
    'sh keeps common flags before disabling interactive mode',
    'sh',
    '-S ./sh -eu +i',
    'errexit nounset',
    true,
  ],
  [
    'ksh93 preserves legacy flags before pipe_fail',
    'ksh',
    '-S ./ksh -eu -o pipe_fail',
    'errexit nounset',
    true,
  ],
  [
    'ksh93 preserves legacy flags before pipe-fail',
    'ksh',
    '-S ./ksh -eu -o pipe-fail',
    'errexit nounset',
    true,
  ],
  [
    'ksh93 preserves legacy flags before --pipe',
    'ksh',
    '-S ./ksh -eu --pipe',
    'errexit nounset',
    true,
  ],
  [
    'ksh93 POSIX reversal never invents brace expansion credit',
    'ksh',
    '-S ./ksh +B +o posix',
    'braceexpand',
    false,
  ],
  ['dash preserves legacy emacs credit', 'dash', '-S ./dash -o emacs', 'emacs', true],
  ['dash preserves legacy vi credit', 'dash', '-S ./dash -o vi', 'vi', true],
  [
    'ksh93 long privileged mode gives no credit',
    'ksh',
    '-S ./ksh --privileged',
    'privileged',
    false,
  ],
  [
    'mksh attached privileged mode gives no credit',
    'mksh',
    '-S ./mksh -oprivileged',
    'privileged',
    false,
  ],
] as const;

it.each(startupRegressions)('%s', (_name, shell, argument, required, expected) => {
  const options = required.split(' ');
  const natives = shell === 'sh' ? (['bash', 'dash'] as const) : [shell];
  for (const native of natives) {
    const executable = startupExecutable(native);
    if (gnuEnv === undefined || executable === undefined) continue;
    const directory = mkdtempSync(join(tmpdir(), 'startup-regression-'));
    try {
      const observed = observedStartupOptions(gnuEnv, argument, executable, shell, directory);
      expect(
        options.every((option) => observed.has(option)),
        argument,
      ).toBe(expected);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
  expect(shebangShell('/usr/bin/env ' + argument)).toBe(shell);
  expectStrictShebang(
    argument,
    shell === 'sh' || shell === 'dash' ? 'posix' : 'bash',
    ':\n',
    expected,
    options,
  );
});

it.each([
  ['Zsh restricted reversal keeps the strict prefix', 'zsh', '-eu -r +r', ['errexit', 'nounset']],
  [
    'Zsh no_badpattern keeps brace expansion',
    'zsh',
    '-o braceexpand -o no_badpattern',
    ['braceexpand'],
  ],
  ['Zsh extended_glob keeps noglob', 'zsh', '-o noglob -o extended_glob', ['noglob']],
  ['dash reached as sh keeps strict flags in -euV', 'sh', '-euV', ['errexit', 'nounset']],
  ['dash reached as sh keeps strict flags before +V', 'sh', '-eu +V', ['errexit', 'nounset']],
] as const)('%s', (_name, shell, flags, options) => {
  const argument = `-S ./${shell} ${flags}`;
  const executable = startupExecutable(shell === 'sh' ? 'dash' : shell);
  if (gnuEnv !== undefined && executable !== undefined) {
    const directory = mkdtempSync(join(tmpdir(), 'startup-legacy-regression-'));
    try {
      const observed = observedStartupOptions(gnuEnv, argument, executable, shell, directory);
      for (const option of options) expect(observed, argument).toContain(option);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
  expectStrictShebang(argument, shell === 'sh' ? 'posix' : 'bash', ':\n', true, options);
  expect(
    applySetOptionChanges(new Set(), shebangOptionChanges('#!/usr/bin/env ' + argument)),
  ).toEqual(mainStartupCredit(argument));
});

it.each([
  ['-S ./ksh -eu -o pipe_fail', 'bash', ['pipefail']],
  ['-S ./ksh --pipe -eu', 'bash', ['errexit', 'nounset']],
  ['--split-s=./dash -eu -o vi', 'posix', ['errexit', 'nounset', 'vi']],
  ['-S ./ksh -o posix +o posix', 'bash', ['braceexpand']],
  ['-S --argv0=bash bash -eu', 'bash', ['errexit', 'nounset']],
] as const)(
  'does not add credit beyond main for the compatibility spelling %s',
  (argument, dialect, options) => {
    for (const option of options) expectStrictShebang(argument, dialect, ':\n', false, [option]);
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

it('keeps portable ash credit within the legacy grammar', () => {
  expectStrictShebang('-S ash -eu', 'posix', ':\n', true, ['errexit', 'nounset']);
  expectStrictShebang('--split-s=ash -eu', 'posix', ':\n', false, ['errexit', 'nounset']);
});

function nativeStartupNames(executable: string): string[] {
  const run = spawnSync(executable, ['-c', 'set -o'], {
    encoding: 'utf8',
    env: nativeEnvironment,
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 2_000,
  });
  expect(run.error).toBeUndefined();
  expect(run.status).toBe(0);
  const names = [...run.stdout.matchAll(/([\w-]+)\s+(?:on|off)(?=\s|$)/gu)].map(([, name]) => name);
  expect(names.length).toBeGreaterThan(0);
  return names;
}

function generatedStartupArguments(shell: string, nativeNames: readonly string[]): string[] {
  let seed = 0x9c30b17;
  function choose<T>(choices: readonly T[]): T {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
    return choices[(seed >>> 16) % choices.length];
  }
  const forms = [
    (command: string) => '-S ' + command,
    (command: string) => '--split-string=' + command,
    (command: string) => `-S --s '${command}'`,
  ];
  const classes = [
    '-euo pipefail',
    '-uoerrexit',
    '-eou pipefail',
    '-euC +onoclobber',
    '-a -e',
    '-eu -opipefail',
    '-eu -onoclobber',
    '-eu -c ":"',
    '-eu -s',
    '-eu /dev/null',
    '-eu -- /dev/null',
    '-eu +',
    '-eu -',
    '-eu ++',
    '-eu +v-',
    '-eu +-clobber',
    '-eu -o pipe_fail',
    '-eu -o pipe-fail',
    '-eu --pipe',
    '--no-noglob -euo pipefail',
    '-o no-noclobber -eu',
    '--no-glob -eu',
    '-eu -o no-errexit',
    '-eu --no-errexit',
    '-r +r -eu',
    '-eu -r +r',
    '--restricted -eu +r',
    '-eu +r',
    '-eu -r',
    '-epu',
    '-eu +i',
    '-eu -i',
    '-euV',
    '-eu +V',
    '-euI',
    '+B +o posix',
    '-B -o posix',
    '-B +o posix',
    '-B -o posix -B',
    '-B -o posix +o posix',
    '-o posix +o posix',
    '-eu -o posix',
    '-o emacs',
    '-o vi',
    '-o vi -o emacs',
    '-o emacs -o vi',
    '-eu -o emacs +o vi',
    '-eu -o vi +o emacs',
    '--privileged',
    '-oprivileged',
    '-o privileged',
    '--posix -eu',
    '-eu -O extglob',
    '-eu -O invalid',
    '--rcfile /dev/null -eu',
    '-eu -o sh_option_letters',
    '-o sh_option_letters -f',
    '-eu -J',
    '-eu -f',
    '-eu -o pipefail +o pipefail',
    '-eu -o unknown',
  ];
  // Zsh's -B and -H name other options. Start the legacy policy options
  // off so a default-on setting cannot masquerade as an effect of those letters.
  if (shell === 'zsh') classes.push('-eu +o braceexpand -B', '-eu +o histexpand -H');
  else classes.push('-eu -B', '-eu -H');
  if (shell === 'bash') {
    classes.push(
      '--verbose -eu',
      '--noprofile --norc -eu',
      '--noediting -eu',
      '--init-file /dev/null -eu',
      '-e -O extglob -u',
      '-eu -O nullglob',
      '-Ca -E -T -P',
    );
  } else if (shell === 'dash') {
    classes.push('-Ca -I -b', '-eu -s +s');
  } else if (shell === 'ksh') {
    classes.push(
      '-h -H -o functrace',
      '+B +o posix -B',
      '-eu -G',
      '-eu -o mark-dirs',
      '-eu -o pipe',
      '-eu -o no_pipefail',
      '-eu -o no-noglob',
    );
  } else if (shell === 'mksh') {
    classes.push('-h -o physical', '-eu -X', '-eu -o inherit_xtrace', '-eu -o vi_esccomplete');
  } else if (shell === 'zsh') {
    classes.push(
      '-CFa -57',
      '-k -w -t',
      '+IK',
      '-o hash_cmds',
      '-o noclobber',
      '-o allexport',
      '-o braceexpand -o no_badpattern',
      '-o noglob -o extended_glob',
    );
  }
  const result = classes.flatMap((flags) => [
    '-S ./' + shell + ' ' + flags,
    choose(forms)('./' + shell + ' ' + flags + choose(['', ' -e', ' +u', ' --', ' /dev/null'])),
  ]);
  for (const argv0 of ['-a sh', '-ash', '--argv0=sh', '--argv0 sh', '--argv0=']) {
    result.push(choose(forms)(argv0 + ' ./' + shell + ' -euo pipefail'));
  }
  for (const name of nativeNames) {
    const variants =
      shell === 'zsh'
        ? [name, name.toUpperCase(), name.slice(0, 2) + '_' + name.slice(2)]
        : [name, name.replaceAll('-', '_'), name.replaceAll('_', '-')];
    for (const spelling of new Set(variants)) {
      result.push('-S ./' + shell + ' -eu -o ' + spelling);
    }
  }
  return [...new Set(result)];
}

// The env forms recognized by the origin/main startup reader. Its unchanged
// set parser keeps changes before an unrecognized word or flag.
function mainStartupCredit(argument: string): ReadonlySet<string> {
  const [split, ...words] = argument.split(/\s+/u);
  const args =
    split === '-S'
      ? words.slice(1)
      : split.startsWith('--split-string=')
        ? words.slice(split === '--split-string=' ? 1 : 0)
        : [];
  return applySetOptionChanges(new Set(), parseSetArguments(args).changes);
}

it.skipIf(gnuEnv === undefined)(
  'retains native-backed main credit across seeded shell spellings and adds only native-backed credit',
  () => {
    if (gnuEnv === undefined) return;
    for (const shell of [...startupShells, 'sh'] as const) {
      const implementations = shell === 'sh' ? (['bash', 'dash'] as const) : [shell];
      const executable =
        shell === 'ksh' || shell === 'mksh' || shell === 'zsh'
          ? startupExecutable(shell)
          : undefined;
      const names = executable === undefined ? [] : nativeStartupNames(executable);
      for (const argument of generatedStartupArguments(shell, names)) {
        let native: ReadonlySet<string> | undefined;
        const appliedByAny = new Set<string>();
        for (const implementation of implementations) {
          const executable = startupExecutable(implementation);
          if (executable === undefined) continue;
          const directory = mkdtempSync(join(tmpdir(), 'startup-property-'));
          try {
            const observed = observedStartupOptions(gnuEnv, argument, executable, shell, directory);
            for (const option of observed) appliedByAny.add(option);
            native =
              native === undefined
                ? observed
                : new Set([...native].filter((opt) => observed.has(opt)));
          } finally {
            rmSync(directory, { recursive: true, force: true });
          }
        }
        if (native === undefined) continue;
        const head = applySetOptionChanges(
          new Set(),
          shebangOptionChanges('#!/usr/bin/env ' + argument),
        );
        const main = mainStartupCredit(argument);
        // The fallback may retain legacy credit across runtimes that disagree.
        // Every new credit must be backed by all selected implementations.
        for (const option of head) {
          if (!main.has(option))
            expect.soft(native, `new credit: ${argument} (${option})`).toContain(option);
        }
        for (const option of main) {
          if (appliedByAny.has(option))
            expect.soft(head, `P2: ${argument} (${option})`).toContain(option);
        }
      }
    }
  },
  45_000,
);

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

  it('does not credit a direct Bash flag when Linux appends a terminal CR to it', () => {
    const source = "#!/bin/bash -e\r\nprintf '🎉 OK\\n'\n";
    if (process.platform === 'linux') {
      expect(runShebang(source)).toMatchObject({ status: 1, stdout: '' });
    }
    expect(
      verifyShell(source, {
        settings: { sh: { strictModePrologue: { allowShebangOnly: true } } },
        rules: { 'sh/require-strict-mode': ['error', { requiredOptions: ['errexit'] }] },
      }).map((message) => message.messageId),
    ).toEqual(['missingStrictMode']);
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
          const run = spawnSync(script, [], { cwd: dir, encoding: 'utf8' });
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
    expectStrictShebang(argument(8), 'posix', DASH_STRICT_BODY, true);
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
    expectStrictShebang(argument, 'posix', DASH_STRICT_BODY, true);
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
    ['-S bash -euo pipefail -O extglob', 0],
    ['--split-s=bash -O extglob -euo pipefail', 0],
    ['-S bash --posix -euo pipefail', 0],
    ['-S bash -euo pipefail --posix', 1],
    ['-S bash -euo pipefail -O no_such_shopt', 2],
  ])('validates Bash startup options in %s before crediting strict flags', (argument, status) => {
    const run = runGnuShebang(argument, BASH_STRICT_BODY);
    if (run !== undefined)
      expect(run).toMatchObject({ status, stdout: status === 0 ? 'OK\n' : '' });
    expectShebangDiagnostics(argument, BASH_STRICT_BODY, 'bash');
    expectStrictShebang(argument, 'bash', BASH_STRICT_BODY, status === 0);
  });

  it('credits the posix option selected in the Bash long-option pass', () => {
    const argument = '-S bash --posix -eu';
    const body = "shopt -qo posix && printf 'OK\\n'\n";
    const run = runGnuShebang(argument, body);
    if (run !== undefined) expect(run).toMatchObject({ status: 0, stdout: 'OK\n' });
    expectStrictShebang(argument, 'bash', body, true, ['posix', 'errexit', 'nounset']);
  });

  it('credits Bash strict flags after a guaranteed rcfile argument', () => {
    const argument = '-S bash --rcfile "${X}" -eu';
    for (const value of [undefined, '', '-u', '/dev/null', 'two words']) {
      const run = runGnuShebang(argument, DASH_STRICT_BODY, value);
      if (run !== undefined) expect(run).toMatchObject({ status: 0, stdout: 'OK\n' });
    }
    expectStrictShebang(argument, 'bash', DASH_STRICT_BODY, true, ['errexit', 'nounset']);
  });

  it.each(['vi', 'emacs'])('does not credit the Bash editing mode %s in a script', (option) => {
    const argument = '-S bash -o ' + option;
    const body = 'if [[ -o ' + option + " ]]; then printf 'ON\\n'; else printf 'OFF\\n'; fi\n";
    const run = runGnuShebang(argument, body);
    if (run !== undefined) expect(run).toMatchObject({ status: 0, stdout: 'OFF\n' });
    expectStrictShebang(argument, 'bash', body, false, [option]);
  });

  it.each([
    ['--split-s=dash -euB', 2],
    ['-S dash -euB', 2],
    ['-S dash -eu -o posix', 2],
    ['-S dash -euI -o pipefail', 0],
    ['-S dash -eu -s +s', 0],
  ])('validates dash startup options in %s before crediting strict flags', (argument, status) => {
    const run = runGnuShebang(argument, DASH_STRICT_BODY);
    if (run !== undefined)
      expect(run).toMatchObject({ status, stdout: status === 0 ? 'OK\n' : '' });
    expectShebangDiagnostics(argument, DASH_STRICT_BODY, 'posix');
    expectStrictShebang(argument, 'posix', DASH_STRICT_BODY, status === 0);
  });

  it.each([
    ['--split-s=bash -eu /dev/null', 'bash'],
    ['--split-s=dash -eu /dev/null', 'posix'],
    ['-S bash -eu -- /dev/null', 'bash'],
    ['-S dash -eu - /dev/null', 'posix'],
  ] as const)(
    'withholds strict-mode credit when %s reads an earlier script operand',
    (argument, dialect) => {
      const run = runGnuShebang(argument, DASH_STRICT_BODY);
      if (run !== undefined) expect(run).toMatchObject({ status: 0, stdout: '' });
      expectShebangDiagnostics(argument, DASH_STRICT_BODY, dialect);
      expectStrictShebang(argument, dialect, DASH_STRICT_BODY, false, ['errexit', 'nounset']);
    },
  );

  it.each(['-S sh -euV', '-S sh -euI'])(
    'keeps the legacy prefix in %s when dash accepts flags Bash rejects',
    (argument) => {
      const dash = runGnuShebang(argument, DASH_STRICT_BODY, undefined, 'dash');
      const bash = runGnuShebang(argument, DASH_STRICT_BODY, undefined, 'bash');
      if (dash !== undefined) expect(dash).toMatchObject({ status: 0, stdout: 'OK\n' });
      if (bash !== undefined) expect(bash.stdout).toBe('');
      expectStrictShebang(argument, 'posix', DASH_STRICT_BODY, true);
    },
  );

  it.each([
    ['--split-s=sh -eu -- /dev/null', 0, ''],
    ['--split-s=sh -eu /dev/null', 0, ''],
    ['--split-s=sh -eu -c "printf command"', 0, 'command'],
    ['--split-s=sh -eu -s', 0, ''],
    ['--split-s=sh -euB', 2, ''],
    ['-S sh -euV -- /dev/null', 0, ''],
    ['-S sh -euV /dev/null', 0, ''],
    ['-S sh -euV -c "printf command"', 0, 'command'],
    ['-S sh -euV -s', 0, ''],
  ])(
    'withholds credit for sh with alternate input or rejected startup flags in %s',
    (argument, status, stdout) => {
      const run = runGnuShebang(argument, DASH_STRICT_BODY, undefined, 'dash');
      if (run !== undefined) expect(run).toMatchObject({ status, stdout });
      expectShebangDiagnostics(argument, DASH_STRICT_BODY, 'posix');
      expectStrictShebang(argument, 'posix', DASH_STRICT_BODY, false);
    },
  );

  it('keeps legacy startup credit for sh when only Bash accepts -O', () => {
    const argument = '-S sh -eu -O extglob';
    const dash = runGnuShebang(argument, DASH_STRICT_BODY, undefined, 'dash');
    const bash = runGnuShebang(argument, DASH_STRICT_BODY, undefined, 'bash');
    if (dash !== undefined) expect(dash).toMatchObject({ status: 2, stdout: '' });
    if (bash !== undefined) expect(bash).toMatchObject({ status: 0, stdout: 'OK\n' });
    expectStrictShebang(argument, 'posix', DASH_STRICT_BODY, true);
  });

  it('does not treat Bats runner arguments as shell startup flags', () => {
    expectStrictShebang('-S bats -eu', 'bash', DASH_STRICT_BODY, false, ['errexit', 'nounset']);
  });

  it.each(['ksh', 'mksh', 'zsh'])('keeps startup pipefail credit for %s', (shell) => {
    expectStrictShebang('-S ' + shell + ' -euo pipefail', 'bash', DASH_STRICT_BODY, true, [
      'errexit',
      'nounset',
      'pipefail',
    ]);
  });

  it.each([
    ['-C', 'noclobber'],
    ['-o noclobber', 'noclobber'],
    ['-a', 'allexport'],
    ['-o allexport', 'allexport'],
    ['-F', 'noglob'],
    ['-5', 'notify'],
    ['-7', 'ignoreeof'],
    ['-k', 'interactive-comments'],
    ['+I', 'braceexpand'],
    ['+K', 'histexpand'],
    ['-w', 'physical'],
    ['-o hash_cmds', 'hashall'],
    ['-t', 'onecmd'],
    ['-p', 'privileged'],
    ['-eu -J', 'nounset'],
    ['-eu -o extendedglob', 'errexit'],
    ['-eu -b', 'nounset'],
    ['-eu +-', 'nounset'],
    ['-onoclobber', 'noclobber'],
    ['-eu -o sh_option_letters', 'nounset'],
  ])('keeps Zsh startup credit for %s (%s)', (flags, option) => {
    expectStrictShebang('-S zsh ' + flags, 'bash', DASH_STRICT_BODY, true, [option]);
  });

  it.each([
    ['-o sh_option_letters -f', 'noglob'],
    ['-o sh_option_letters -b', 'notify'],
    ['-o sh_option_letters +o sh_option_letters -F', 'noglob'],
  ])(
    'does not add Zsh credit beyond main in alternate option-letter mode for %s',
    (flags, option) => {
      expectStrictShebang('-S zsh ' + flags, 'bash', DASH_STRICT_BODY, false, [option]);
    },
  );

  it.each([
    '-eu -A',
    '-eu -o keyword',
    '-eu -o shin_stdin',
    '-eu --stdin',
    '-eu -J -c "printf command"',
    '-eu -J -s',
    '-eu -J /dev/null',
    '-eu -J -b -x',
    '-eu -o no_errexit',
    '-eu --no-errexit',
    '-eu -b /dev/null',
    '-eu -o extendedglob +u',
    '-eu -o sh_option_letters -b /dev/null',
  ])('withholds Zsh strict-mode credit for %s', (flags) => {
    expectStrictShebang('-S zsh ' + flags, 'bash', DASH_STRICT_BODY, false, ['errexit', 'nounset']);
  });

  it.each([
    ['ksh -G -e', 'errexit'],
    ['ksh -eu -E', 'nounset'],
    ['ksh -eu --posix', 'errexit'],
    ['ksh -eu +-', 'errexit'],
    ['ksh -H', 'histexpand'],
    ['ksh -h', 'hashall'],
    ['ksh -o functrace', 'functrace'],
    ['mksh -h', 'hashall'],
    ['mksh -o physical', 'physical'],
    ['mksh -eu -o nounset', 'nounset'],
    ['mksh -eu -X', 'errexit'],
  ])('keeps Korn shell startup credit for %s (%s)', (invocation, option) => {
    expectStrictShebang('-S ' + invocation, 'bash', DASH_STRICT_BODY, true, [option]);
  });

  it.each([
    ['ksh -eu -D', 'errexit'],
    ['ksh -E', 'errtrace'],
    ['ksh -B -o posix', 'braceexpand'],
    ['ksh -eu --no-errexit', 'errexit'],
    ['ksh -x +', 'xtrace'],
    ['ksh -v -', 'verbose'],
    ['mksh -eu -o stdin', 'errexit'],
  ])('withholds Korn shell startup credit for %s (%s)', (invocation, option) => {
    expectStrictShebang('-S ' + invocation, 'bash', DASH_STRICT_BODY, false, [option]);
  });

  it.each([
    ['bash', 'bash', '-Ca', 'noclobber'],
    ['bash', 'bash', '-Ca', 'allexport'],
    ['bash', 'bash', '-P', 'physical'],
    ['bash', 'bash', '-E', 'errtrace'],
    ['bash', 'bash', '-T', 'functrace'],
    ['dash', 'posix', '-Ca', 'noclobber'],
    ['dash', 'posix', '-Ca', 'allexport'],
    ['dash', 'posix', '-I', 'ignoreeof'],
    ['dash', 'posix', '-b', 'notify'],
  ] as const)(
    'keeps %s startup credit in the %s dialect for %s (%s)',
    (shell, dialect, flags, option) => {
      const argument = `-S ${shell} ${flags}`;
      const body = `set -o | awk '$1 == "${option}" && $2 == "on" { print "OK" }'\n`;
      const native = runGnuShebang(argument, body);
      if (native !== undefined) expect(native).toMatchObject({ status: 0, stdout: 'OK\n' });
      expectStrictShebang(argument, dialect, body, true, [option]);
    },
  );

  it.each([
    ['+ -eu', true],
    ['-eu +', true],
    ['-eu -', true],
    ['- -eu', false],
    ['-eu -- +', false],
  ] as const)('interprets lone startup arguments in %s', (flags, readsFlags) => {
    const body = DASH_STRICT_BODY;
    for (const shell of ['dash', 'bash'] as const) {
      const argument = '-S sh ' + flags;
      const run = runGnuShebang(argument, body, undefined, shell);
      if (run !== undefined) {
        expect(run.stdout).toBe(readsFlags ? 'OK\n' : '');
        if (readsFlags) expect(run.status).toBe(0);
        else expect(run.status).not.toBe(0);
      }
    }
    expectStrictShebang('-S sh ' + flags, 'posix', body, readsFlags);
  });

  it.each(['ksh', 'mksh', 'zsh'])(
    'keeps startup credit around a lone plus or minus for %s',
    (shell) => {
      for (const flags of ['-euo pipefail +', '-euo pipefail -']) {
        expectStrictShebang('-S ' + shell + ' ' + flags, 'bash', DASH_STRICT_BODY, true, [
          'errexit',
          'nounset',
          'pipefail',
        ]);
      }
      for (const flags of ['+ -euo pipefail', '- -euo pipefail', '-euo pipefail -- +']) {
        expectStrictShebang('-S ' + shell + ' ' + flags, 'bash', DASH_STRICT_BODY, false, [
          'errexit',
          'nounset',
          'pipefail',
        ]);
      }
    },
  );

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
        env: { PATH: process.env.PATH },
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
      const run = spawnSync(gnuEnv, [argument, '-c', 'printf OK'], { encoding: 'utf8' });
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
        env: { PATH: process.env.PATH },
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
