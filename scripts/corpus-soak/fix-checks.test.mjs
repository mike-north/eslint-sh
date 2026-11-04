/**
 * Tests for the soak's fix-quality checks (`fix-checks.mjs`, issue #199).
 *
 * Every expected value is written by hand from the fixture text. The last
 * suite runs the checks against the built plugin (`packages/eslint-plugin/dist`,
 * so `pnpm build` comes first) on scripts in which several rules fix
 * overlapping or adjacent text.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  applyEdit,
  conflictGroups,
  conflictViolations,
  describeShell,
  idempotenceViolations,
  syntaxAccepts,
} from './fix-checks.mjs';

const edit = (start, end, text, ruleId = 'r') => ({ range: [start, end], text, ruleId });

test('applyEdit replaces the range and counts around a leading BOM', () => {
  assert.equal(applyEdit('echo 🎉 x\n', { range: [8, 9], text: 'y' }), 'echo 🎉 y\n');
  assert.equal(applyEdit('﻿ab', { range: [1, 2], text: 'X' }), '﻿aX');
});

test('describeShell names the program and its version, and is undefined for a missing one', () => {
  const bash = describeShell('bash');
  assert.ok(bash, 'bash is installed');
  assert.match(bash.version, /bash/i);
  assert.equal(describeShell('no-such-shell-for-eslint-sh'), undefined);
});

test('describeShell without --version or dpkg still identifies the binary by path and hash', () => {
  const none = () => undefined;
  const shell = describeShell('sh', none);
  assert.ok(shell);
  assert.equal(shell.version, 'unknown');
  assert.match(shell.path, /sh$/);
  assert.ok(shell.realPath.startsWith('/'));
  assert.match(shell.sha256, /^[0-9a-f]{64}$/);
  const fromDpkg = describeShell('sh', (cmd) => (cmd === 'dpkg-query' ? '1.2-3' : undefined));
  assert.match(fromDpkg.version, /^\S+ 1\.2-3 \(dpkg\)$/);
});

test('syntaxAccepts accepts valid scripts and reports the first complaint for a broken one', () => {
  const bash = describeShell('bash').path;
  assert.deepEqual(syntaxAccepts(bash, 'echo "你好 🎉"\nif true; then :; fi\n'), { ok: true });
  const rejected = syntaxAccepts(bash, 'if true; then\n  echo 你好\n');
  assert.equal(rejected.ok, false);
  assert.match(rejected.error, /syntax error|unexpected end of file/);
});

test('syntaxAccepts runs nothing: -n only parses', () => {
  const bash = describeShell('bash').path;
  assert.equal(syntaxAccepts(bash, 'exit 7\nfalse\n').ok, true);
});

test('conflictGroups joins edits that overlap or abut, and drops lone edits', () => {
  const groups = conflictGroups([
    edit(30, 31, 'far'),
    edit(10, 20, '', 'a'),
    edit(20, 25, '', 'b'), // abuts a
    edit(0, 0, 'x', 'c'),
    edit(0, 0, 'y', 'd'), // same insertion point as c
    edit(5, 6, 'z', 'e'),
  ]);
  assert.deepEqual(
    groups.map((g) => [g.start, g.end, g.edits.map((e) => e.ruleId)]),
    [
      [0, 0, ['c', 'd']],
      [10, 25, ['a', 'b']],
    ],
  );
});

test('conflictGroups chains: an edit spanning two others puts all three together', () => {
  const groups = conflictGroups([edit(0, 4, 'A'), edit(8, 12, 'B'), edit(3, 9, 'C')]);
  assert.deepEqual(
    groups.map((g) => [g.start, g.end, g.edits.length]),
    [[0, 12, 3]],
  );
});

test('conflictViolations: two insertions at one offset, both kept once, pass', () => {
  const text = 'echo 你好\n';
  const edits = [edit(0, 0, '#!/bin/sh\n', 'shebang'), edit(0, 0, 'set -eu\n', 'strict')];
  assert.deepEqual(conflictViolations(text, edits, '#!/bin/sh\nset -eu\necho 你好\n'), []);
});

test('conflictViolations: a lost character of untouched text is reported', () => {
  const text = 'echo 你好\n';
  const edits = [edit(0, 0, 'A\n', 'one'), edit(0, 0, 'B\n', 'two')];
  const lost = conflictViolations(text, edits, 'A\nB\necho 你\n');
  assert.deepEqual(lost, [
    { kind: 'not-a-subset-application', rules: ['one', 'two'], range: [0, 0] },
    { kind: 'lost-text', rules: ['one', 'two'], range: [0, 0] },
  ]);
});

test('conflictViolations: an insertion applied twice is reported as duplicated', () => {
  const text = 'echo 🎉\n';
  const edits = [edit(0, 0, 'A\n', 'one'), edit(0, 0, 'B\n', 'two')];
  const duplicated = conflictViolations(text, edits, 'A\nB\nA\necho 🎉\n');
  assert.deepEqual(duplicated, [
    { kind: 'not-a-subset-application', rules: ['one', 'two'], range: [0, 0] },
    { kind: 'duplicated-text', rules: ['one', 'two'], range: [0, 0] },
  ]);
});

test('conflictViolations: text inside a deleting edit may vanish; abutting deletions pass', () => {
  const text = '# a\n# b\necho 你\n';
  const edits = [edit(0, 4, '', 'del1'), edit(4, 8, '', 'del2')];
  assert.deepEqual(conflictViolations(text, edits, 'echo 你\n'), []);
});

test('conflictViolations: a file with no conflict group is not checked', () => {
  assert.deepEqual(conflictViolations('abc', [edit(0, 0, 'X')], 'completely different'), []);
});

test('conflictViolations: a BOM is set aside on both sides', () => {
  const edits = [edit(0, 0, 'A', 'one'), edit(0, 0, 'B', 'two')];
  assert.deepEqual(conflictViolations('﻿你', edits, '﻿AB你'), []);
});

test('idempotenceViolations: identical settled results pass', () => {
  const settled = { output: 'a\n', messages: [{ ruleId: 'sh/x', message: 'm', line: 1 }] };
  assert.deepEqual(idempotenceViolations(settled, { ...settled }), []);
});

test('idempotenceViolations: a second pass that changes the text names the rules it applied', () => {
  const pending = (ruleId) => ({
    ruleId,
    message: 'm',
    line: 1,
    column: 1,
    fix: { range: [0, 0], text: 'x' },
  });
  const first = { output: 'a\n', messages: [pending('sh/b'), pending('sh/a'), pending('sh/b')] };
  const second = { output: 'xa\n', messages: [] };
  assert.deepEqual(
    idempotenceViolations(first, second).filter((v) => v.kind === 'changed-on-second-pass'),
    [{ kind: 'changed-on-second-pass', rules: ['sh/a', 'sh/b'] }],
  );
});

test('idempotenceViolations: a second pass that changes the text is reported', () => {
  const first = { output: 'a\n', messages: [] };
  const second = { output: 'a\na\n', messages: [] };
  assert.deepEqual(idempotenceViolations(first, second), [
    { kind: 'changed-on-second-pass', rules: [] },
  ]);
});

test('idempotenceViolations: a fixable finding the first run left is unsettled; a new one is new', () => {
  const fixable = (ruleId, message, line) => ({
    ruleId,
    message,
    line,
    column: 1,
    fix: { range: [0, 0], text: '' },
  });
  const first = { output: 'a\n', messages: [fixable('sh/x', 'm', 3)] };
  const second = { output: 'a\n', messages: [fixable('sh/x', 'm', 3), fixable('sh/y', 'n', 4)] };
  assert.deepEqual(idempotenceViolations(first, second), [
    { kind: 'unsettled-fixable-finding', ruleId: 'sh/x', line: 3, column: 1 },
    { kind: 'new-fixable-finding', ruleId: 'sh/y', line: 4 },
  ]);
});

test('idempotenceViolations: a remaining finding without a fix is not fixable', () => {
  const plain = { ruleId: 'sh/x', message: 'm', line: 1, column: 1 };
  const result = { output: 'a\n', messages: [plain] };
  assert.deepEqual(idempotenceViolations(result, { ...result }), []);
});

/** The built plugin and ESLint, the way the soak loads them. */
async function loadPlugin() {
  const pluginDir = fileURLToPath(new URL('../../packages/eslint-plugin/', import.meta.url));
  const require = createRequire(`${pluginDir}package.json`);
  const { Linter } = await import(pathToFileURL(require.resolve('eslint')).href);
  const { default: sh, commentPragma } = await import(
    pathToFileURL(`${pluginDir}dist/index.js`).href
  );
  return { Linter, sh, commentPragma };
}

test('real rules: overlapping and adjacent fixes keep every character and add none', async () => {
  const { Linter, sh, commentPragma } = await loadPlugin();
  const linter = new Linter({ configType: 'flat' });
  const run = (rules, code) => {
    const config = [
      {
        files: ['**'],
        plugins: { sh },
        language: 'sh/sh',
        settings: { sh: { declarationConvention: commentPragma } },
        rules,
      },
    ];
    const messages = linter.verify(code, config, 'fixture.sh');
    const edits = messages
      .filter((m) => m.fix)
      .map((m) => ({ range: m.fix.range, text: m.fix.text, ruleId: m.ruleId }));
    const fixed = linter.verifyAndFix(code, config, 'fixture.sh');
    return { edits, fixed };
  };

  const cases = [
    {
      name: 'a shebang and a strict-mode prologue both insert at offset 0',
      rules: { 'sh/require-shebang': 'error', 'sh/require-strict-mode': 'error' },
      code: 'echo 🎉 "你好"\n',
      output: '#!/usr/bin/env bash\nset -euo pipefail\necho 🎉 "你好"\n',
      groups: [[0, 0]],
    },
    {
      name: 'three declaration lines are removed whole, each abutting the next',
      rules: { 'sh/no-unused-declarations': 'error' },
      code: '# uses: a\n# uses: b\n# uses: c\necho 你\n',
      output: 'echo 你\n',
      groups: [[0, 30]],
    },
    {
      name: 'two reports in one function carry the same local declaration at one offset',
      rules: { 'sh/prefer-local': 'error' },
      code: 'f() {\n  a=1\n  b="日本"\n}\n',
      output: 'f() {\n  local a b\n  a=1\n  b="日本"\n}\n',
      groups: [[8, 8]],
    },
    {
      name: 'prefer-local and strict-mode edit different places in one file: no group',
      rules: { 'sh/prefer-local': 'error', 'sh/require-strict-mode': 'error' },
      code: '#!/bin/bash\nf() {\n  a=1\n}\n',
      output: '#!/bin/bash\nset -euo pipefail\nf() {\n  local a\n  a=1\n}\n',
      groups: [],
    },
  ];
  for (const c of cases) {
    const { edits, fixed } = run(c.rules, c.code);
    assert.equal(fixed.output, c.output, `${c.name}: --fix output`);
    assert.deepEqual(
      conflictGroups(edits).map((g) => [g.start, g.end]),
      c.groups,
      `${c.name}: conflict groups`,
    );
    assert.deepEqual(conflictViolations(c.code, edits, fixed.output), [], `${c.name}: violations`);
    // The same fixtures are stable: --fix over the output changes nothing.
    const config = [
      {
        files: ['**'],
        plugins: { sh },
        language: 'sh/sh',
        settings: { sh: { declarationConvention: commentPragma } },
        rules: c.rules,
      },
    ];
    const second = linter.verifyAndFix(fixed.output, config, 'fixture.sh');
    assert.deepEqual(idempotenceViolations(fixed, second), [], `${c.name}: idempotence`);
  }
});

test('the shebang and prologue edits: a cut-short or doubled --fix output is caught', () => {
  const code = 'echo 🎉 "你好"\n';
  const edits = [
    edit(0, 0, '#!/usr/bin/env bash\n', 'sh/require-shebang'),
    edit(0, 0, 'set -euo pipefail\n', 'sh/require-strict-mode'),
  ];
  const rules = ['sh/require-shebang', 'sh/require-strict-mode'];
  // A fix whose rule later stops reporting may leave its text out: the file's own text is
  // all there, so that is not flagged...
  assert.deepEqual(conflictViolations(code, edits, '#!/usr/bin/env bash\necho 🎉 "你好"\n'), []);
  // ...but the file's own text cut short is lost, and a doubled insertion is duplicated.
  assert.deepEqual(
    conflictViolations(code, edits, '#!/usr/bin/env bash\nset -euo pipefail\necho 🎉 "你"\n'),
    [
      { kind: 'not-a-subset-application', rules, range: [0, 0] },
      { kind: 'lost-text', rules, range: [0, 0] },
    ],
  );
  assert.deepEqual(
    conflictViolations(
      code,
      edits,
      '#!/usr/bin/env bash\n#!/usr/bin/env bash\nset -euo pipefail\necho 🎉 "你好"\n',
    ),
    [
      { kind: 'not-a-subset-application', rules, range: [0, 0] },
      { kind: 'duplicated-text', rules, range: [0, 0] },
    ],
  );
});

test('conflictViolations: outputs that apply no consistent subset of two abutting fixes fail', () => {
  const text = 'abcdef';
  const edits = [edit(1, 3, 'X', 'one'), edit(3, 5, 'Y', 'two')];
  const stuck = { kind: 'not-a-subset-application', rules: ['one', 'two'], range: [1, 5] };
  // Both fixes (they abut, so they do not overlap), or either alone, or neither: all fine.
  for (const ok of ['aXYf', 'aXdef', 'abcYf', 'abcdef']) {
    assert.deepEqual(conflictViolations(text, edits, ok), [], ok);
  }
  // Each of these keeps every untouched character and adds no more than the fixes insert,
  // yet is no subset of the fixes applied: a half-applied pair.
  for (const bad of ['aXdf', 'aYcf']) {
    assert.ok(
      conflictViolations(text, edits, bad).some((v) => v.kind === stuck.kind),
      bad,
    );
  }
});

test('conflictViolations: truly overlapping fixes may not both be applied', () => {
  const text = 'abcdef';
  const edits = [edit(1, 4, 'X', 'one'), edit(3, 5, 'Y', 'two')];
  for (const ok of ['aXef', 'abcYf', 'abcdef']) {
    assert.deepEqual(conflictViolations(text, edits, ok), [], ok);
  }
  assert.ok(
    conflictViolations(text, edits, 'aXYf').some((v) => v.kind === 'not-a-subset-application'),
  );
});

test('conflictViolations: insertions at one offset may land in either order', () => {
  const edits = [edit(0, 0, 'A', 'one'), edit(0, 0, 'B', 'two')];
  assert.deepEqual(conflictViolations('z', edits, 'ABz'), []);
  assert.deepEqual(conflictViolations('z', edits, 'BAz'), []);
  assert.ok(
    conflictViolations('z', edits, 'AAz').some((v) => v.kind === 'not-a-subset-application'),
  );
});

test('conflictViolations: the same fix offered twice may be applied once, not twice', () => {
  const edits = [edit(0, 0, 'L', 'one'), edit(0, 0, 'L', 'one')];
  assert.deepEqual(conflictViolations('z', edits, 'Lz'), []);
  assert.ok(
    conflictViolations('z', edits, 'LLz').some((v) => v.kind === 'not-a-subset-application'),
  );
});
