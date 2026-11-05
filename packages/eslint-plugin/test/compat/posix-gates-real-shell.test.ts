/**
 * The POSIX-only gates checked against a real POSIX shell (issue #210, criterion
 * 4): a construct `posix-portable` reports really fails on dash, the alternative
 * its message names really works there, and a construct the preset leaves to
 * shellcheck does what the scope note says it does.
 *
 * Every expected status and output is written by hand from the behaviour recorded
 * in design/POSIX-PORTABLE-SCOPE.md. dash is what makes these constructs fail;
 * `bash --posix` accepts all of them, which the last suite pins so nobody takes
 * Bash's POSIX mode for a portability check.
 *
 * Outside CI a machine without dash skips these suites. In CI a missing dash
 * fails them rather than passing without checking anything.
 *
 * @see https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html — sections 2.4 and 2.9.1.4
 * @see https://pubs.opengroup.org/onlinepubs/9799919799/utilities/echo.html
 * @see ../../../../design/POSIX-PORTABLE-SCOPE.md
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Linter } from 'eslint';
import { defineConfig } from 'eslint/config';
import { beforeAll, describe, expect, it } from 'vitest';
import sh from '../../src/index.js';

/** Whether `shell` can be run on this machine at all. */
function isInstalled(shell: string): boolean {
  return spawnSync(shell, ['-c', 'exit 0']).status === 0;
}

/** Skip only where nothing promises the shell exists: a developer's machine. */
const SKIP_DASH = !isInstalled('dash') && process.env.CI === undefined;
const SKIP_BASH = !isInstalled('bash') && process.env.CI === undefined;

/** The directory scripts run in. It holds `lib.sh`, the file sourcing fixtures read. */
let workdir: string;

beforeAll(() => {
  workdir = mkdtempSync(join(tmpdir(), 'eslint-sh-posix-gates-'));
  writeFileSync(join(workdir, 'lib.sh'), 'echo from-lib\n');
});

/** What a shell did with a script. */
interface ShellRun {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs `script` under `command` in {@link workdir}. */
function run(command: readonly string[], script: string): ShellRun {
  const [shell = '', ...args] = command;
  const result = spawnSync(shell, [...args, '-c', script], { cwd: workdir, encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const DASH = ['dash'];
const BASH_POSIX = ['bash', '--posix'];

/** The `ruleId`s `posix-portable` reports on `script`, one per finding, in order. */
function posixPortableFindings(script: string): readonly (string | null)[] {
  const linter = new Linter({ configType: 'flat' });
  const config = defineConfig([{ files: ['**/*.sh'], extends: [sh.configs['posix-portable']] }]);
  return linter.verify(script, config, { filename: 'a.sh' }).map((message) => message.ruleId);
}

/** Prefixes `body` with the prologue `posix-portable` requires, so only `body` can report. */
function strict(body: string): string {
  return `#!/bin/sh\nset -eu\n${body}\n`;
}

describe.skipIf(SKIP_DASH)('reported constructs fail on dash', () => {
  it('[[ stops a strict script with status 127', () => {
    const script = strict('[[ a = a ]]\necho not-reached');
    expect(posixPortableFindings(script)).toEqual(['sh/compat/no-double-bracket']);
    const result = run(DASH, script);
    expect(result.status).toBe(127);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('[[: not found');
  });

  it('[[ in an if condition silently takes the else branch', () => {
    const script = strict('if [[ a = a ]]; then echo then; else echo else; fi');
    expect(posixPortableFindings(script)).toEqual(['sh/compat/no-double-bracket']);
    const result = run(DASH, script);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('else\n');
    expect(result.stderr).toContain('[[: not found');
  });

  it('let stops a strict script with status 127, leaving the variable unset', () => {
    const script = strict('let n=1+2\necho not-reached');
    expect(posixPortableFindings(script)).toEqual(['sh/compat/no-let']);
    const result = run(DASH, script);
    expect(result.status).toBe(127);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('let: not found');
  });

  it('source stops a strict script with status 127, without reading the file', () => {
    const script = strict('source ./lib.sh\necho not-reached');
    expect(posixPortableFindings(script)).toEqual(['sh/compat/no-source']);
    const result = run(DASH, script);
    expect(result.status).toBe(127);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('source: not found');
  });

  it('command does not rescue them, so following the wrapper is right', () => {
    const script = strict('command let n=1\necho not-reached');
    expect(posixPortableFindings(script)).toEqual(['sh/compat/no-let']);
    expect(run(DASH, script).status).toBe(127);
  });
});

describe.skipIf(SKIP_DASH)('the alternatives the messages name work on dash', () => {
  it.each([
    ['[ for a test', 'if [ a = a ]; then echo then; else echo else; fi', 'then\n'],
    ['case for a pattern', 'case abc in a*) echo matched ;; esac', 'matched\n'],
    ['arithmetic expansion for let', 'n=$((1 + 2)); echo "$n"', '3\n'],
    ['dot for source', '. ./lib.sh', 'from-lib\n'],
  ] as const)('%s', (_name, body, stdout) => {
    const script = strict(body);
    expect(posixPortableFindings(script)).toEqual([]);
    const result = run(DASH, script);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(stdout);
  });
});

describe.skipIf(SKIP_DASH)('what the exemptions rest on', () => {
  it.each([
    ['let', 'let() { echo shim; }\nlet n=1'],
    ['source', 'source() { echo shim; }\nsource ./lib.sh'],
  ] as const)('a %s function in the file runs on dash, so nothing is reported', (_name, body) => {
    const script = strict(body);
    expect(posixPortableFindings(script)).toEqual([]);
    const result = run(DASH, script);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('shim\n');
  });

  it.each([
    ['command let', 'let() { echo shim; }\ncommand let n=1', 'sh/compat/no-let', 'let: not found'],
    [
      'command source',
      'source() { echo shim; }\ncommand source ./lib.sh',
      'sh/compat/no-source',
      'source: not found',
    ],
    [
      'builtin let',
      'let() { echo shim; }\nbuiltin let n=1',
      'sh/compat/no-let',
      'builtin: not found',
    ],
    [
      'builtin source',
      'source() { echo shim; }\nbuiltin source ./lib.sh',
      'sh/compat/no-source',
      'builtin: not found',
    ],
  ] as const)(
    '%s never runs the function in the file, so it is reported',
    (_name, body, ruleId, stderr) => {
      const script = strict(body);
      expect(posixPortableFindings(script)).toEqual([ruleId]);
      const result = run(DASH, script);
      expect(result.status).toBe(127);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain(stderr);
    },
  );

  it.each([
    ['a call before the definition', 'let n=1\nlet() { :; }', 'let: not found'],
    [
      'a definition in a branch not taken',
      'if false; then let() { :; }; fi\nlet n=1',
      'let: not found',
    ],
    ['a definition in a subshell', '(let() { :; })\nlet n=1', 'let: not found'],
    ['a definition in a function never called', 'f() { let() { :; }; }\nlet n=1', 'let: not found'],
    ['a later unset -f', 'let() { :; }\nunset -f let\nlet n=1', 'let: not found'],
    [
      'a source call before the definition',
      'source ./lib.sh\nsource() { :; }',
      'source: not found',
    ],
    [
      'a later unset -f of source',
      'source() { :; }\nunset -f source\nsource ./lib.sh',
      'source: not found',
    ],
  ] as const)(
    'the name check does not prove the function exists: %s stays silent and fails',
    (_name, body, stderr) => {
      const script = strict(body);
      expect(posixPortableFindings(script)).toEqual([]);
      const result = run(DASH, script);
      expect(result.status).toBe(127);
      expect(result.stderr).toContain(stderr);
    },
  );

  it('dot on a missing file ends the script with status 2, so a fallback never runs', () => {
    const result = run(DASH, '. ./missing || echo fallback\necho after');
    expect(result.status).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('cannot open ./missing');
  });

  it('source on dash is not found, so the same fallback does run', () => {
    const result = run(DASH, 'source ./missing || echo fallback\necho after');
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('fallback\nafter\n');
  });

  it('testing the file first keeps a fallback with dot', () => {
    const result = run(
      DASH,
      'if [ -r ./missing ]; then . ./missing; else echo fallback; fi\necho after',
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('fallback\nafter\n');
  });

  it('command -v let only asks: it runs no let and prints no error', () => {
    const script = strict('command -v let || echo absent');
    expect(posixPortableFindings(script)).toEqual([]);
    const result = run(DASH, script);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('absent\n');
    expect(result.stderr).toBe('');
  });

  it.each([
    [
      'the then body of a -n test',
      'if [ -n "${BASH_VERSION-}" ]; then source ./lib.sh; fi\necho ran',
    ],
    ['the else body of a -z test', 'if [ -z "${BASH_VERSION-}" ]; then echo ran; else let n=1; fi'],
    ['the right side of &&', '[ -n "${ZSH_VERSION-}" ] && [[ -o nomatch ]]\necho ran'],
    ['the right side of ||', '[ -z "${ZSH_VERSION-}" ] || [[ -o nomatch ]]\necho ran'],
    ['after an early exit', 'echo ran\n[ -n "${ZSH_VERSION-}" ] || exit 0\n[[ -o nomatch ]]'],
  ] as const)('dash never reaches %s, so nothing is reported', (_name, body) => {
    const script = strict(body);
    expect(posixPortableFindings(script)).toEqual([]);
    const result = run(DASH, script);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('ran\n');
    expect(result.stderr).toBe('');
  });

  it('dash ignores operands after the file on dot, so source a b gets no suggestion', () => {
    writeFileSync(join(workdir, 'count.sh'), 'echo "$#"\n');
    expect(run(DASH, '. ./count.sh a b').stdout).toBe('0\n');
  });

  it('a name with no slash is not found by dot in the current directory, so it gets no suggestion', () => {
    const result = run(DASH, '. lib.sh');
    expect(result.status).not.toBe(0);
    expect(result.stdout).toBe('');
  });
});

describe.skipIf(SKIP_DASH)('constructs the preset leaves to shellcheck', () => {
  it('local works on dash, so no finding could claim it fails there', () => {
    const script = strict('f() { local v=1; echo "$v"; }\nf');
    expect(posixPortableFindings(script)).toEqual([]);
    const result = run(DASH, script);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('1\n');
  });

  it('echo -e exits 0 on dash and prints the flag as text: wrong output, not a failure', () => {
    const script = strict('echo -e x');
    expect(posixPortableFindings(script)).toEqual([]);
    const result = run(DASH, script);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('-e x\n');
  });
});

describe.skipIf(SKIP_DASH)('the reproduction from the issue', () => {
  const REPRODUCTION = `#!/bin/sh
set -eu
if [[ "$1" == "x" ]]; then echo hi; fi
let n=1+2
f() { local v=1; echo "$v"; }
source ./lib.sh
echo -e "x"
`;

  it('reports [[, let and source at error, and neither local nor echo -e', () => {
    const linter = new Linter({ configType: 'flat' });
    const config = defineConfig([
      {
        files: ['**/*.sh'],
        extends: [sh.configs.recommended, sh.configs['posix-portable']],
      },
    ]);
    const findings = linter
      .verify(REPRODUCTION, config, { filename: 'a.sh' })
      .map(({ ruleId, line, column, severity }) => ({ ruleId, line, column, severity }));
    expect(findings).toEqual([
      { ruleId: 'sh/compat/no-double-bracket', line: 3, column: 4, severity: 2 },
      { ruleId: 'sh/compat/no-let', line: 4, column: 1, severity: 2 },
      { ruleId: 'sh/compat/no-source', line: 6, column: 1, severity: 2 },
    ]);
  });
});

describe.skipIf(SKIP_BASH)('bash --posix is not a portability check', () => {
  it.each([
    ['[[', 'if [[ a = a ]]; then echo then; else echo else; fi', 'then\n'],
    ['let', 'let n=1+2; echo "$n"', '3\n'],
    ['source', 'source ./lib.sh', 'from-lib\n'],
  ] as const)('it accepts %s, which dash does not', (_name, script, stdout) => {
    const result = run(BASH_POSIX, script);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(stdout);
  });

  it('dot on a missing file ends the script under POSIX mode, with status 1', () => {
    const result = run(BASH_POSIX, '. ./missing || echo fallback\necho after');
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
  });

  it('source on a missing file runs the fallback outside POSIX mode', () => {
    const result = run(['bash'], 'source ./missing || echo fallback\necho after');
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('fallback\nafter\n');
  });
});
