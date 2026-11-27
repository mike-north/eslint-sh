/**
 * Tests of the property checks themselves, so that a clean fuzz run means
 * what it says: the boundary and line-ending predicates on hand-built
 * inputs, the batched edit-parse search, and the checker end to end on
 * programs whose outcome is known in advance. Needs `pnpm build`.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import {
  boundaryProblem,
  createChecker,
  editsThatBreakParsing,
  indexOfLoc,
  lineEndingProblem,
  lineStarts,
} from './properties.mjs';
import { shellsUnavailable } from './sandbox.mjs';
import { knownIssueOf } from './known-issues.mjs';

describe('boundaryProblem', () => {
  it('accepts every index between characters', () => {
    for (const index of [0, 1, 3, 4]) assert.equal(boundaryProblem('a😀b', index), null);
    assert.equal(boundaryProblem('a\r\nb', 1), null);
    assert.equal(boundaryProblem('a\r\nb', 3), null);
  });

  it('rejects an index inside a surrogate pair or a CRLF, or outside the text', () => {
    assert.match(boundaryProblem('a😀b', 2), /surrogate pair/u);
    assert.match(boundaryProblem('a\r\nb', 2), /CRLF/u);
    assert.match(boundaryProblem('ab', 3), /outside/u);
    assert.match(boundaryProblem('ab', -1), /outside/u);
    assert.match(boundaryProblem('ab', 0.5), /not an integer/u);
  });
});

describe('indexOfLoc', () => {
  const text = 'ab\r\n😀\n';
  const starts = lineStarts(text);

  it('maps one-based locations to indices, counting a line break as part of its line', () => {
    assert.deepEqual(starts, [0, 4, 7]);
    assert.deepEqual(indexOfLoc(text, starts, 1, 1), { index: 0 });
    assert.deepEqual(indexOfLoc(text, starts, 1, 4), { index: 3 });
    assert.deepEqual(indexOfLoc(text, starts, 2, 3), { index: 6 });
    assert.deepEqual(indexOfLoc(text, starts, 3, 1), { index: 7 });
  });

  it('reports a location past the end of its line or outside the text', () => {
    assert.match(indexOfLoc(text, starts, 1, 5).problem, /outside line 1/u);
    assert.match(indexOfLoc(text, starts, 4, 1).problem, /line 4/u);
    assert.match(indexOfLoc(text, starts, 3, 2).problem, /outside line 3/u);
  });
});

describe('lineEndingProblem', () => {
  it('rejects a bare \\n written into a CRLF file and a \\r written into an LF file', () => {
    assert.match(lineEndingProblem('crlf', 'local x\n  '), /bare/u);
    assert.equal(lineEndingProblem('crlf', 'local x\r\n  '), null);
    assert.match(lineEndingProblem('lf', 'x\r\n'), /\\r/u);
    assert.equal(lineEndingProblem('lf', 'x\n'), null);
    assert.equal(lineEndingProblem('mixed', 'x\n'), null);
  });
});

describe('editsThatBreakParsing', () => {
  // A stand-in parser: text parses unless it contains `!`.
  const parses = (text) => !text.includes('!');
  const entry = (from, to, text) => ({ edit: { range: [from, to], text } });

  it('finds exactly the edits that break parsing alone, among non-overlapping and overlapping ones', () => {
    const edits = [
      entry(0, 1, 'x'),
      entry(2, 3, '!'),
      entry(2, 4, 'yy'),
      entry(5, 5, '!'),
      entry(6, 7, 'z'),
    ];
    const broken = editsThatBreakParsing('abcdefgh', edits, parses);
    assert.deepEqual(
      broken.map((e) => e.edit.range),
      [
        [2, 3],
        [5, 5],
      ],
    );
    assert.deepEqual(
      edits.map((e) => e.breaks === true),
      [false, true, false, true, false],
    );
  });

  it('parses once per batch when nothing breaks', () => {
    let calls = 0;
    const counting = (text) => {
      calls++;
      return parses(text);
    };
    editsThatBreakParsing(
      'abcdefgh',
      [entry(0, 1, 'x'), entry(2, 3, 'y'), entry(4, 5, 'z')],
      counting,
    );
    assert.equal(calls, 1);
  });
});

it('checks a CRLF shebang fix that replaces a leading BOM in ESLint coordinates', async () => {
  const checker = await createChecker({ runShells: false });
  try {
    const { failures, stats } = checker.check({
      seed: 1,
      dialect: 'bash',
      text: '\uFEFFprintf "%s" "日本語 🎉 e\u0301" # end\r\n',
      expectedStatus: 0,
    });
    assert.deepEqual(failures, []);
    assert.equal(stats['fix:sh/require-shebang'], 1);
  } finally {
    checker.dispose();
  }
});

describe('createChecker end to end', { skip: shellsUnavailable() ?? false }, () => {
  let checker;
  before(async () => {
    checker = await createChecker({ runShells: true });
  });
  after(() => checker.dispose());

  it('passes a correct program that only gains a shebang and strict mode', () => {
    const { failures, stats } = checker.check({
      seed: 1,
      dialect: 'bash',
      text: 'printf "%s\\n" "héllo 😀"\r\n',
      expectedStatus: 0,
    });
    assert.deepEqual(failures, []);
    assert.ok(stats.fixes >= 2);
    assert.ok(stats.behaviourRuns >= 1);
  });

  it('reports a fix that changes behaviour, and names the rule that made it', () => {
    // `x=$(false)` does not stop the script, so it prints `after`; with the
    // strict prologue the fix inserts, the failed substitution exits with 1.
    const { failures } = checker.check({
      seed: 1,
      dialect: 'bash',
      text: '#!/bin/bash\nx=$(false)\nprintf "%s\\n" after\n',
      expectedStatus: 0,
    });
    const signatures = failures.map((f) => f.signature).sort();
    assert.deepEqual(signatures, [
      'behaviour|(fix-all)|fix-all:bash',
      'behaviour|sh/require-strict-mode|fix:bash',
    ]);
  });

  it('reports a misbehaving original as a generator bug, not an eslint-sh one', () => {
    const { failures } = checker.check({
      seed: 1,
      dialect: 'posix',
      text: 'false\n',
      expectedStatus: 0,
    });
    assert.deepEqual([...new Set(failures.map((f) => f.property))], ['generator']);
  });

  it('finds every location in bounds for an indented pragma line', () => {
    // The first bug this fuzzer found: the indentation shifted
    // `no-unused-declarations`' report past the end of its line, until
    // `ShellSourceCode.getLocFromIndex` counted from the start of the text.
    const { failures } = checker.check({
      seed: 1,
      dialect: 'bash',
      text: '#!/bin/bash\n  # uses: jq\nset -euo pipefail\nprintf "%s\\n" x\n',
      expectedStatus: 0,
    });
    assert.deepEqual(
      failures.filter((f) => f.property === 'boundary'),
      [],
    );
  });
});

describe('knownIssueOf', () => {
  const parseFailure = { signature: 'parse|(language)|original', detail: '1:1 Parsing error: x' };

  it('matches the comment-backslash issue only when the program holds such a comment', () => {
    assert.equal(
      knownIssueOf(parseFailure, { text: '{\np #\\\n}\n' })?.id,
      'sh-ast-comment-backslash-continues-line',
    );
    assert.equal(
      knownIssueOf(parseFailure, { text: '{\r\np #\\\r\n}\r\n' })?.id,
      'sh-ast-comment-backslash-continues-line',
    );
    assert.equal(knownIssueOf(parseFailure, { text: 'echo a\\\nb\n' }), undefined);
    assert.equal(knownIssueOf(parseFailure, { text: 'x="#a\\"\n' }), undefined);
  });

  it('never treats a failure of another property as a known parse issue', () => {
    const failure = { ...parseFailure, signature: 'edit-parses|sh/quote-expansions|suggestion' };
    assert.equal(knownIssueOf(failure, { text: '{\np #\\\n}\n' }), undefined);
  });
});

describe('knownIssueOf, non-ASCII here-document delimiters', () => {
  const parseFailure = {
    signature: 'parse|(language)|original',
    detail: '9:1 reached EOF without closing quote',
  };

  it('matches any parse failure of a program that opens such a here-document', () => {
    for (const text of ['cat <<ЕОФ\nЕОФ\n', "cat <<-'é'\né\n", 'cat << "日本"\n日本\n']) {
      assert.equal(knownIssueOf(parseFailure, { text })?.id, 'sh-ast-heredoc-non-ascii-delimiter');
    }
    assert.equal(knownIssueOf(parseFailure, { text: 'cat <<EOF\nEOF\n' }), undefined);
  });
});

describe('knownIssueOf, a here-document body inside an open parenthesis', () => {
  const parseFailure = {
    signature: 'parse|(language)|original',
    detail: '1:5 unclosed here-document `X`',
  };

  it('matches when the operator line ends inside a `(` it opened', () => {
    for (const text of [
      'cat <<A\nbody\nA\ncat <<X; (\nbody\nX\n)\n',
      'cat <<X; (\nbody\nX\n)\n',
      'cat <<X; y=$(\nbody\nX\n)\n',
      'cat <<X; ( :\r\nbody\r\nX\r\n)\r\n',
    ]) {
      assert.equal(
        knownIssueOf(parseFailure, { text })?.id,
        'sh-ast-heredoc-body-inside-open-paren',
      );
    }
    assert.equal(knownIssueOf(parseFailure, { text: 'cat <<X; (echo a)\nbody\nX\n' }), undefined);
  });

  it('ignores parentheses that are quoted, escaped, commented out or not after a here-document', () => {
    for (const text of [
      "cat <<X; printf '%s' '('\nbody\nX\n",
      'cat <<X; echo "("\nbody\nX\n',
      'cat <<X; echo \\(\nbody\nX\n',
      'cat <<X; : # (\nbody\nX\n',
      "cat <<< '('\n",
      'echo ( <<\n',
      'cat <<X; (echo a\u2028b)\nbody\nX\n',
      'cat <<X; $((1 + 2))\nbody\nX\n',
      // A body line that only looks like the bug's opener is document text.
      'cat <<X\ncat <<Y; (\nX\n',
      "cat <<-'E O'\n\tcat <<Y; (\n\tE O\n",
    ]) {
      assert.equal(knownIssueOf(parseFailure, { text }), undefined, JSON.stringify(text));
    }
  });
});
