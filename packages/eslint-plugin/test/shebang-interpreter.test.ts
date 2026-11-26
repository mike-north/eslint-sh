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
import { shebangShell } from '../src/rules/shebang-interpreter.js';
import { verifyShell } from './helpers.js';

describe('shebangShell: env spellings', () => {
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
