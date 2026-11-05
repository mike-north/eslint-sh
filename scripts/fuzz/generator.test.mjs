/**
 * Tests of the seeded random source and the program generator: determinism,
 * the features the grammar promises to produce, and the well-behavedness
 * invariants the `behaviour` property relies on, checked in real shells.
 */
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { STDIN_TEXT, generateProgram, runnableText } from './generator.mjs';
import { Rng } from './rng.mjs';
import { SHELLS, createSandbox, shellsUnavailable } from './sandbox.mjs';

/** The programs for seeds `from .. to-1`. */
function programs(from, to) {
  const out = [];
  for (let seed = from; seed < to; seed++) out.push(generateProgram(seed));
  return out;
}

describe('Rng', () => {
  it('yields the same sequence for the same seed and a different one for another', () => {
    const draws = (seed) => {
      const rng = new Rng(seed);
      return Array.from({ length: 16 }, () => rng.next());
    };
    assert.deepEqual(draws(7), draws(7));
    assert.notDeepEqual(draws(7), draws(8));
  });

  it('keeps int(), range() and pick() inside their bounds', () => {
    const rng = new Rng(1);
    for (let i = 0; i < 2000; i++) {
      const n = rng.int(5);
      assert.ok(Number.isInteger(n) && n >= 0 && n < 5);
      const r = rng.range(-2, 2);
      assert.ok(r >= -2 && r <= 2);
      assert.ok(['a', 'b'].includes(rng.pick(['a', 'b'])));
    }
  });

  it('never chooses a zero-weight alternative', () => {
    const rng = new Rng(3);
    for (let i = 0; i < 2000; i++) {
      assert.notEqual(
        rng.weighted([
          [1, 'yes'],
          [0, 'never'],
          [2, 'also'],
        ]),
        'never',
      );
    }
  });

  it('rejects a seed outside [0, 2^32)', () => {
    assert.throws(() => new Rng(-1), RangeError);
    assert.throws(() => new Rng(2 ** 32), RangeError);
    assert.throws(() => new Rng(1.5), RangeError);
  });
});

describe('generateProgram', () => {
  it('is a pure function of the seed', () => {
    for (const seed of [1, 2, 99, 123456, 4294967295]) {
      assert.deepEqual(generateProgram(seed), generateProgram(seed));
    }
    assert.notEqual(generateProgram(1).text, generateProgram(2).text);
  });

  // Bash on macOS in a UTF-8 locale reads a lead byte as part of the name, so
  // these programs failed with "unbound variable" there and not on Linux.
  it('braces a name followed by a non-ASCII character', () => {
    for (const program of programs(1, 400)) {
      assert.doesNotMatch(program.text, /(?<!\\)\$[A-Za-z_][A-Za-z0-9_]*[^\p{ASCII}]/u);
    }
  });

  it('produces every feature the grammar stresses within a few hundred seeds', () => {
    const sample = programs(1, 400);
    const some = (predicate) => sample.some(predicate);
    const features = {
      'a Bash program': some((p) => p.dialect === 'bash'),
      'a POSIX program': some((p) => p.dialect === 'posix'),
      'a Bash 3.2 support floor': some((p) => p.minBashVersion === '3.2'),
      'a CRLF program': some((p) => p.lineEnding === 'crlf' && !/[^\r]\n/u.test(p.text)),
      'a mixed line-ending program': some((p) => p.lineEnding === 'mixed'),
      'an astral-plane character': some((p) => /[\u{10000}-\u{10FFFF}]/u.test(p.text)),
      'a combining mark': some((p) => /\p{M}/u.test(p.text)),
      'a ZWJ sequence': some((p) => p.text.includes('\u200d')),
      'a Unicode line separator': some((p) => /[\u2028\u2029]/u.test(p.text)),
      'a tab-stripped here-document': some((p) => p.text.includes('<<-')),
      'a quoted here-document': some((p) => /<<-? ?'/u.test(p.text)),
      'two here-documents on one line': some((p) => /<<[^\n]*; cat <</u.test(p.text)),
      'a command substitution nested in another': some((p) => /\$\([^)\n]*\$\(/u.test(p.text)),
      'an ANSI-C quoted string with a \\U escape': some((p) =>
        /\$'[^'\n]*\\U[0-9a-f]{8}/u.test(p.text),
      ),
      'an array literal': some((p) => /=\('/u.test(p.text) || /=\("/u.test(p.text)),
      'a function': some((p) => /\(\) \{|^function /mu.test(p.text)),
      'a directive comment': some((p) => p.text.includes('# eslint-disable')),
      'a uses pragma': some((p) => /^[ \t]*# ?uses:/mu.test(p.text)),
    };
    const missing = Object.entries(features)
      .filter(([, present]) => !present)
      .map(([name]) => name);
    assert.deepEqual(missing, []);
  });

  it('emits \\r only as part of a CRLF line break, so runnableText is exact', () => {
    for (const p of programs(1, 300)) {
      assert.doesNotMatch(p.text, /\r(?!\n)/u, `seed ${p.seed}`);
      assert.doesNotMatch(runnableText(p.text), /\r/u, `seed ${p.seed}`);
    }
  });
});

describe(
  'generated programs are well-behaved in real shells',
  { skip: shellsUnavailable() ?? false },
  () => {
    // The invariants the `behaviour` property relies on: each program exits with
    // its expected status, writes nothing to stderr, and does exactly the same with
    // strict mode turned on before its first line.
    const sandbox = createSandbox();
    for (const p of programs(1, 80)) {
      it(`seed ${p.seed} (${p.dialect}, ${p.lineEnding})`, () => {
        const text = runnableText(p.text);
        const strict = `${p.dialect === 'bash' ? 'set -euo pipefail' : 'set -eu'}\n${text}`;
        for (const [label, argv] of SHELLS[p.dialect]) {
          const plain = sandbox.run(argv, text);
          assert.equal(plain.timedOut, false, `${label}: timed out`);
          assert.equal(plain.stderr, '', `${label}: stderr`);
          assert.equal(plain.status, p.expectedStatus, `${label}: status`);
          const strictRun = sandbox.run(argv, strict);
          assert.equal(strictRun.status, plain.status, `${label}: status under strict mode`);
          assert.equal(strictRun.stdout, plain.stdout, `${label}: stdout under strict mode`);
          assert.equal(strictRun.stderr, '', `${label}: stderr under strict mode`);
        }
      });
    }
    it('feeds every program the same standard input', () => {
      const result = sandbox.run(['bash'], 'cat\n');
      assert.equal(result.stdout, STDIN_TEXT);
    });
    it('confines PATH to cat', () => {
      const result = sandbox.run(['bash'], 'command -v ls || printf "%s\\n" none\n');
      assert.equal(result.stdout, 'none\n');
    });
    after(() => sandbox.dispose());
  },
);
