/**
 * Tests of how the fuzzer decides whether real shells can run: a stock Mac's
 * Bash 3.2 misreads generated programs, and a missing shell must not look like
 * hundreds of failures. Each case runs in a child with a `PATH` holding only
 * stand-in shells, so it does not depend on what this machine has installed.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';

const sandboxModule = new URL('./sandbox.mjs', import.meta.url).href;
const shellPath = spawnSync('sh', ['-c', 'command -v sh'], { encoding: 'utf8' }).stdout.trim();

describe('shellsUnavailable', () => {
  const dirs = [];
  after(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });

  /** The result of `shellsUnavailable()` with only the given stand-ins on `PATH`. */
  function check({ bash, dash, ci = false }) {
    const dir = mkdtempSync(join(tmpdir(), 'eslint-sh-fuzz-shells-'));
    dirs.push(dir);
    symlinkSync(shellPath, join(dir, 'sh'));
    const stub = (name, body) => {
      writeFileSync(join(dir, name), `#!${shellPath}\n${body}\n`);
      chmodSync(join(dir, name), 0o755);
    };
    if (bash !== undefined) stub('bash', `echo ${bash}`);
    if (dash) stub('dash', 'exit 0');
    const script = `const { shellsUnavailable } = await import(${JSON.stringify(sandboxModule)});
      console.log(JSON.stringify(shellsUnavailable()));`;
    return spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      encoding: 'utf8',
      env: { PATH: dir, ...(ci ? { CI: 'true' } : {}) },
    });
  }

  it('is null with Bash 5 and dash', () => {
    const result = check({ bash: 5, dash: true });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout), null);
  });

  it('names a Bash older than 5', () => {
    const result = check({ bash: 3, dash: true });
    assert.match(JSON.parse(result.stdout), /bash on PATH is version 3/u);
  });

  it('names a missing dash', () => {
    const result = check({ bash: 5, dash: false });
    assert.match(JSON.parse(result.stdout), /dash is not installed/u);
  });

  it('names a missing bash', () => {
    const result = check({ dash: true });
    assert.match(JSON.parse(result.stdout), /bash is not installed/u);
  });

  it('throws on CI, so that CI never skips the shells', () => {
    const result = check({ bash: 3, dash: true, ci: true });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /CI must run the real-shell properties/u);
  });
});
