// Exercises the real matrix driver with tiny pinned source archives and
// controlled download/build failures. No compiler or network is needed here;
// the full source-build matrix remains a manual evidence-gathering operation.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const here = dirname(fileURLToPath(import.meta.url));
const driver = readFileSync(join(here, 'run.sh'), 'utf8');

/** A miniature source release keeps failures observable at the driver's CLI. */
function fixture(
  t,
  { label = 'bash-5.1', configure = 'exit 0', make = 'ln -s "$FIXTURE_SHELL" bash' } = {},
) {
  const root = mkdtempSync(join(tmpdir(), 'compat-driver-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, 'bin');
  const work = join(root, 'work');
  const probes = join(root, 'probes');
  const source = join(root, 'release');
  for (const dir of [bin, probes, source, join(work, 'downloads'), join(work, 'build/other-1')]) {
    mkdirSync(dir, { recursive: true });
  }
  // A healthy later column proves an earlier failure does not abort the run.
  symlinkSync('/bin/bash', join(work, 'build/other-1/other'));
  writeFileSync(join(probes, 'ok.sh'), '# checks: prints ok\n# expect: ok\nprintf "ok\\n"\n');
  writeFileSync(join(source, 'configure'), `#!/bin/sh\n${configure}\n`, { mode: 0o755 });
  const tarball = join(work, `downloads/${label}.tar.gz`);
  assert.equal(spawnSync('tar', ['-czf', tarball, '-C', root, 'release']).status, 0);
  const sha = createHash('sha256').update(readFileSync(tarball)).digest('hex');
  const script = join(root, 'run.sh');
  writeFileSync(
    script,
    driver.replace(
      /SHELLS=\([\s\S]*?\n\)/,
      `SHELLS=(\n"${label}|https://example.invalid/${label}.tar.gz|${sha}"\n"other-1|https://example.invalid/other.tar.gz|unused"\n)`,
    ),
  );
  writeFileSync(join(bin, 'curl'), '#!/bin/sh\nexit 22\n', { mode: 0o755 });
  // These fixed probes terminate immediately. Timeout enforcement belongs to
  // the manual matrix; exercising the driver's outcomes must not require a
  // developer to install GNU coreutils just to run the regression suite.
  writeFileSync(join(bin, 'timeout'), '#!/bin/sh\nshift\nexec "$@"\n', { mode: 0o755 });
  writeFileSync(join(bin, 'getconf'), '#!/bin/sh\necho 18\n', { mode: 0o755 });
  writeFileSync(join(bin, 'make'), `#!/bin/sh\necho "$*" >> "$MAKE_CALLS"\n${make}\n`, {
    mode: 0o755,
  });
  const calls = join(root, 'make-calls');
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    MAKE_CALLS: calls,
    FIXTURE_SHELL: '/bin/bash',
  };
  return {
    root,
    work,
    tarball,
    script,
    calls,
    run: (extraEnv = {}) =>
      spawnSync('/bin/bash', [script, '--probes', probes, '--work', work], {
        env: { ...env, ...extraEnv },
        encoding: 'utf8',
      }),
  };
}

/** Each failure must be identifiable in both diagnostics and its table column. */
function expectFailure(result, reason) {
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, new RegExp(`bash-5.1: ${reason}`, 'i'));
  assert.ok(result.stdout.includes(`| ${reason} | yes |`), result.stdout);
}

test('a checksum mismatch fails the run but preserves later shell results', (t) => {
  const f = fixture(t);
  writeFileSync(f.tarball, 'corrupt archive');
  const result = f.run();
  expectFailure(result, 'checksum mismatch');
  assert.match(result.stderr, /expected [a-f0-9]{64}, got [a-f0-9]{64}/);
});

test('a failed download fails the run but preserves later shell results', (t) => {
  const f = fixture(t);
  rmSync(f.tarball);
  expectFailure(f.run(), 'download failed');
});

test('parallel make is capped at two jobs and retried serially', (t) => {
  const f = fixture(t, { make: '[ "$1" != -j2 ] || exit 1\nln -s "$FIXTURE_SHELL" bash' });
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /\| yes \| yes \|/);
  assert.equal(readFileSync(f.calls, 'utf8'), '-j2\n-j1\n');
  assert.match(readFileSync(join(f.work, 'logs/build-bash-5.1.log'), 'utf8'), /retrying.*serially/);
});

test('a failed configure cannot be hidden by a later make success', (t) => {
  const f = fixture(t, { configure: 'exit 9' });
  expectFailure(f.run(), 'build failed');
});

test('failed parallel and serial builds are reported even if make leaves a binary', (t) => {
  const f = fixture(t, { make: 'ln -s "$FIXTURE_SHELL" bash\nexit 1' });
  expectFailure(f.run(), 'build failed');
  // A partial executable is not a reusable successful build on the next run.
  expectFailure(f.run(), 'build failed');
});

test('a missing probes directory is an argument error without a raw cd diagnostic', (t) => {
  const f = fixture(t);
  const result = spawnSync('/bin/bash', [f.script, '--probes', join(f.root, 'missing')], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /--probes:.*not.*directory/);
  assert.doesNotMatch(result.stderr, /line \d+: cd:/);
});

test('legacy Bash configure receives newer, checksum-pinned platform helpers', (t) => {
  const f = fixture(t, {
    label: 'bash-3.2',
    configure:
      'test "$(support/config.guess)" = aarch64-unknown-linux-gnu || exit 9\ntest "$(support/config.sub)" = aarch64-unknown-linux-gnu || exit 9\necho "recognized aarch64"',
  });
  // The legacy release deliberately has no usable helpers. Only the separately
  // pinned support archive can make configure recognize this architecture.
  const release = join(f.root, 'bash-5.3/support');
  mkdirSync(release, { recursive: true });
  for (const name of ['config.guess', 'config.sub']) {
    writeFileSync(join(release, name), '#!/bin/sh\necho aarch64-unknown-linux-gnu\n', {
      mode: 0o755,
    });
  }
  const support = join(f.work, 'downloads/bash-5.3.tar.gz');
  assert.equal(spawnSync('tar', ['-czf', support, '-C', f.root, 'bash-5.3']).status, 0);
  const sha = createHash('sha256').update(readFileSync(support)).digest('hex');
  writeFileSync(
    f.script,
    readFileSync(f.script, 'utf8').replace(/SUPPORT_SHA="[^"]+"/, `SUPPORT_SHA="${sha}"`),
  );
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /\| yes \| yes \|/);
  assert.match(readFileSync(join(f.work, 'logs/build-bash-3.2.log'), 'utf8'), /recognized aarch64/);
});

test('driver fixtures run without a host timeout utility', (t) => {
  const f = fixture(t);
  const bin = join(f.root, 'bin');
  // Expose only the ordinary tools the driver uses, explicitly excluding host
  // timeout/gtimeout. This also exercises the macOS shasum fallback on Linux.
  for (const name of [
    'basename',
    'cut',
    'dirname',
    'env',
    'gzip',
    'head',
    'ln',
    'mkdir',
    'mktemp',
    'mv',
    'rm',
    'sed',
    'shasum',
    'tar',
  ]) {
    const command = spawnSync('/bin/sh', ['-c', 'command -v "$1"', 'sh', name], {
      encoding: 'utf8',
    });
    assert.equal(command.status, 0, `missing test prerequisite: ${name}`);
    symlinkSync(command.stdout.trim(), join(bin, name));
  }
  const result = f.run({ PATH: bin });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /\| yes \| yes \|/);
});
