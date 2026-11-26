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
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { shebangShell } from '../src/rules/shebang-interpreter.js';
import { verifyShell } from './helpers.js';

describe('shebangShell: env spellings', () => {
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
    if (process.platform === 'linux') {
      const run = spawnSync('/usr/bin/env', [argument, '-c', 'printf OK'], {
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
    if (process.platform === 'linux') {
      const run = spawnSync('/usr/bin/env', [argument, '-c', 'printf OK'], { encoding: 'utf8' });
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
    if (process.platform === 'linux') {
      const run = spawnSync('/usr/bin/env', [argument, '-c', 'printf OK'], {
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
