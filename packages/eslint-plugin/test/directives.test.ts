/**
 * Tests for https://github.com/mike-north/eslint-sh/issues/22:
 * `ShellSourceCode.getDisableDirectives()` / `getInlineConfigNodes()` /
 * `applyInlineConfig()` — the suppression and inline-config surface.
 *
 * Criterion → test mapping (see the PR description for the authoritative
 * copy of this mapping):
 *   1. all four directive forms + rule-list filtering →
 *      `describe('criterion 1 ...')`
 *   2. justification capture →
 *      `describe('criterion 2 ...')`
 *   3. reportUnusedDisableDirectives "for free" →
 *      `describe('criterion 3 ...')`
 *   4. noInlineConfig / per-line-disable split →
 *      `describe('criterion 4 (adjusted — see issue #22 comment) ...')`
 *   5. configurable directive prefix →
 *      `describe('criterion 5 ...')`
 *   6. multibyte fixture →
 *      `describe('criterion 6 ...')`
 *
 * All suppression/inline-config behavior is exercised through a real
 * `eslint` 10 `Linter.verify()` (via `verifyShell`, see `helpers.ts`, and
 * `verifyShellWithLinterOptions` below for the one case — `linterOptions`
 * — `verifyShell` doesn't expose), with a tiny always-firing probe rule
 * standing in for "some rule that would otherwise report" — exactly the
 * pattern `integration.test.ts` and `multibyte.test.ts` already use. Where
 * the assertion is about the *shape* of the data our `SourceCode` returns
 * (justification text, rule-list values) rather than about suppression
 * happening, `ShellSourceCode` is constructed directly against
 * `sh-ast`'s real parse-with-positions output — this asserts our
 * object's return shape against the `@eslint/core` `Directive` contract
 * directly, which a `Linter.verify()` run cannot observe (ESLint never
 * surfaces `justification` in its own lint messages).
 *
 * @see design/ARCHITECTURE.md — "SourceCode and Language objects"
 * @see https://eslint.org/docs/latest/extend/languages — "getDisableDirectives",
 *   "getInlineConfigNodes", "applyInlineConfig"
 * @see @eslint/core's `Directive`/`SourceCodeBase` types (`node_modules/@eslint/core`)
 * @see @eslint/json's `JSONSourceCode` (github.com/eslint/json,
 *   `src/languages/json-source-code.js`) — the named ecosystem precedent
 */
import { Linter } from 'eslint';
import type { Linter as LinterNS } from 'eslint';
import { parseWithPositionsSync } from 'sh-ast';
import { adaptSyntaxFile } from '../src/language/syntax-view.js';
import type { ShellNode as ShNode } from '../src/index.js';
import { describe, expect, it } from 'vitest';
import shPlugin from '../src/index.js';
import { ShellSourceCode } from '../src/language/shell-source-code.js';
import { verifyShell } from './helpers.js';

const sh = String.raw;

/**
 * A rule that reports unconditionally on every `CallExpr` — a stand-in for
 * "some rule that would otherwise report", parameterized by an id so two
 * instances can be told apart in assertions (mirrors `litProbeRule` in
 * `integration.test.ts`).
 */
function alwaysReportRule(id: string) {
  return {
    create(context: { report: (descriptor: { node: ShNode; message: string }) => void }) {
      return {
        CallExpr(node: ShNode) {
          context.report({ node, message: `${id}:${String(node.loc.start.line)}` });
        },
      };
    },
  };
}

/**
 * A rule that reports only when the command word is statically `echo` —
 * used where a test needs a rule that *doesn't* fire on every line (e.g.
 * criterion 3's "the directive suppressed nothing" scenario).
 */
const onlyEchoRule = {
  create(context: { report: (descriptor: { node: ShNode; message: string }) => void }) {
    return {
      CallExpr(node: ShNode) {
        const first = (node.args as ShNode[] | undefined)?.[0];
        const firstPart = (first?.parts as ShNode[] | undefined)?.[0];
        if (firstPart?.type === 'Lit' && firstPart.value === 'echo') {
          context.report({ node, message: 'only-echo' });
        }
      },
    };
  },
};

const probePlugins = {
  probe: {
    rules: {
      'always-a': alwaysReportRule('a'),
      'always-b': alwaysReportRule('b'),
      'always-c': alwaysReportRule('c'),
      'only-echo': onlyEchoRule,
    },
  },
};

/** Lines at which `${id}:` messages (from `alwaysReportRule`) were reported, in order. */
function reportedLines(messages: { message: string }[], id: string): number[] {
  return messages
    .filter((m) => m.message.startsWith(`${id}:`))
    .map((m) => Number(m.message.slice(id.length + 1)));
}

/**
 * `verifyShell` (helpers.ts) intentionally doesn't expose `linterOptions`
 * (none of the criteria in issue #20 needed it); criteria 3 and 4 here do,
 * so this builds the same real flat-config `Linter.verify()` call with
 * `linterOptions` included.
 */
function verifyShellWithLinterOptions(
  code: string,
  linterOptions: Record<string, unknown>,
  languageOptions?: Record<string, unknown>,
): LinterNS.LintMessage[] {
  const linter = new Linter();
  return linter.verify(
    code,
    {
      files: ['**/*.sh'],
      plugins: { sh: shPlugin, ...probePlugins },
      language: 'sh/sh',
      linterOptions,
      ...(languageOptions ? { languageOptions } : {}),
      rules: {
        'probe/always-a': 'error',
        'probe/always-b': 'error',
        'probe/only-echo': 'error',
      },
    },
    { filename: 'test.sh' },
  );
}

describe('criterion 1: all four directive forms suppress correctly, including rule-list filtering', () => {
  it('eslint-disable-next-line suppresses the listed rule for exactly the following line', () => {
    const fixture = sh`echo one
# eslint-disable-next-line probe/always-a
echo two
echo three
`;
    const messages = verifyShell(fixture, {
      plugins: probePlugins,
      rules: { 'probe/always-a': 'error', 'probe/always-b': 'error' },
    });

    // Suppressed on line 3 (the line the comment precedes) only.
    expect(reportedLines(messages, 'a')).toEqual([1, 4]);
    // A different, unlisted rule is entirely unaffected.
    expect(reportedLines(messages, 'b')).toEqual([1, 3, 4]);
  });

  it('eslint-disable-next-line with a comma-separated rule list suppresses only the listed rules (rule-list filtering)', () => {
    const fixture = sh`echo one
# eslint-disable-next-line probe/always-a, probe/always-b
echo two
echo three
`;
    const messages = verifyShell(fixture, {
      plugins: probePlugins,
      rules: {
        'probe/always-a': 'error',
        'probe/always-b': 'error',
        'probe/always-c': 'error',
      },
    });

    expect(reportedLines(messages, 'a')).toEqual([1, 4]);
    expect(reportedLines(messages, 'b')).toEqual([1, 4]);
    // Not in the list — unaffected, proving the list is actually filtering
    // rather than the directive suppressing everything on the line.
    expect(reportedLines(messages, 'c')).toEqual([1, 3, 4]);
  });

  it('eslint-disable-line suppresses the listed rule for its own line only', () => {
    const fixture = sh`echo one
echo two # eslint-disable-line probe/always-a
echo three
`;
    const messages = verifyShell(fixture, {
      plugins: probePlugins,
      rules: { 'probe/always-a': 'error', 'probe/always-b': 'error' },
    });

    expect(reportedLines(messages, 'a')).toEqual([1, 3]);
    expect(reportedLines(messages, 'b')).toEqual([1, 2, 3]);
  });

  it('eslint-disable / eslint-enable suppresses the listed rule for the whole range in between', () => {
    const fixture = sh`echo one
# eslint-disable probe/always-a
echo two
echo three
# eslint-enable probe/always-a
echo four
`;
    const messages = verifyShell(fixture, {
      plugins: probePlugins,
      rules: { 'probe/always-a': 'error', 'probe/always-b': 'error' },
    });

    // Lines 3 and 4 (between the disable/enable pair) are suppressed;
    // lines 1 and 6 (outside the range) are not.
    expect(reportedLines(messages, 'a')).toEqual([1, 6]);
    expect(reportedLines(messages, 'b')).toEqual([1, 3, 4, 6]);
  });

  // Backs the `eslint-sh` README Troubleshooting entry "A disable
  // directive's rule id doesn't match anything I've registered" — that
  // entry's exact quoted message and "at the directive's location" claim
  // are pinned here, not just exercised loosely by a substring/ruleId check.
  // @see ../../eslint-sh/README.md — "A disable directive's rule id doesn't
  //   match anything I've registered"
  it('negative: a comment referencing an unrecognized rule id in the disable list reports a config error and does not suppress anything else', () => {
    const fixture = sh`echo one
# eslint-disable-next-line probe/no-such-rule
echo two
`;
    const messages = verifyShell(fixture, {
      plugins: probePlugins,
      rules: { 'probe/always-a': 'error' },
    });

    // ESLint core itself flags the unresolvable rule id in the directive —
    // not something our SourceCode has to special-case. Pin the exact
    // message text the README quotes verbatim, and the location: the
    // directive comment is on line 2, column 1 (whole-line comment, no
    // indentation) of the fixture above.
    const notFoundMessage = messages.find((m) => m.ruleId === 'probe/no-such-rule');
    expect(notFoundMessage).toMatchObject({
      message: "Definition for rule 'probe/no-such-rule' was not found.",
      line: 2,
      column: 1,
    });
    // Since the directive never resolved to a real rule, `always-a` (which
    // has nothing to do with the bogus directive) still fires everywhere.
    expect(reportedLines(messages, 'a')).toEqual([1, 3]);
  });

  it('negative: a near-miss directive spelling (missing hyphen) is not recognized as a directive at all', () => {
    const fixture = sh`echo one
# eslint-disable-nextline probe/always-a
echo two
`;
    const messages = verifyShell(fixture, {
      plugins: probePlugins,
      rules: { 'probe/always-a': 'error' },
    });

    // Nothing suppressed — "disable-nextline" (no hyphen before "line") is
    // not one of the four recognized labels.
    expect(reportedLines(messages, 'a')).toEqual([1, 3]);
  });
});

describe('criterion 2: justifications ("-- reason") are captured and surfaced per the @eslint/core Directive contract', () => {
  it('getDisableDirectives() returns {type, value, justification} for all four forms, matching @eslint/core’s Directive shape', () => {
    const source = sh`echo one
# eslint-disable-next-line probe/a, probe/b -- justified reason
echo two
echo three # eslint-disable-line probe/c -- line reason
# eslint-disable probe/d
echo four
# eslint-enable probe/d
`;
    const parsed = parseWithPositionsSync(source, { KeepComments: true });
    const ast = adaptSyntaxFile(parsed.File, source, parsed.Positions);
    const sourceCode = new ShellSourceCode({ text: source, ast });
    const { directives, problems } = sourceCode.getDisableDirectives();

    expect(problems).toEqual([]);
    expect(
      directives.map((d) => ({ type: d.type, value: d.value, justification: d.justification })),
    ).toEqual([
      { type: 'disable-next-line', value: 'probe/a, probe/b', justification: 'justified reason' },
      { type: 'disable-line', value: 'probe/c', justification: 'line reason' },
      { type: 'disable', value: 'probe/d', justification: '' },
      { type: 'enable', value: 'probe/d', justification: '' },
    ]);
  });

  it('directives without a "--" justification report an empty-string justification, not undefined', () => {
    const source = sh`echo one
# eslint-disable-next-line probe/a
echo two
`;
    const parsed = parseWithPositionsSync(source, { KeepComments: true });
    const ast = adaptSyntaxFile(parsed.File, source, parsed.Positions);
    const sourceCode = new ShellSourceCode({ text: source, ast });
    const { directives } = sourceCode.getDisableDirectives();

    expect(directives).toHaveLength(1);
    expect(directives[0]?.justification).toBe('');
  });
});

describe('regression: comments are returned in source order regardless of AST field ordering (Copilot review, PR #29)', () => {
  it('getDisableDirectives() returns directives in source order even when a later-in-source comment is attached to an AST field visited before an earlier-in-source comment nested deeper in the tree', () => {
    // `Stmt`'s own trailing comment (`comments`) is a field visited *before*
    // `Stmt.cmd` is recursed into (verified against a real parse — see the
    // PR description). So an assignment statement whose command
    // substitution contains its own trailing comment, plus a trailing
    // comment on the assignment statement itself (physically *after* the
    // substitution's closing paren), produces exactly this mismatch: the
    // structurally-outer, source-later comment is discovered by `walk()`
    // before the structurally-nested, source-earlier one.
    const source = sh`x=$(
  echo two
  # eslint-disable-next-line probe/inner -- nested
) # eslint-disable-next-line probe/outer -- outer
echo three
`;
    const parsed = parseWithPositionsSync(source, { KeepComments: true });
    const ast = adaptSyntaxFile(parsed.File, source, parsed.Positions);
    const sourceCode = new ShellSourceCode({ text: source, ast });

    const inlineConfigNodes = sourceCode.getInlineConfigNodes();
    // Ascending by range start — i.e. source order, not AST-field order.
    const starts = inlineConfigNodes.map((node) => node.range[0]);
    expect(starts).toEqual([...starts].sort((a, b) => a - b));

    const { directives } = sourceCode.getDisableDirectives();
    expect(directives.map((d) => d.value)).toEqual(['probe/inner', 'probe/outer']);
  });
});

describe('criterion 3: reportUnusedDisableDirectives reports an unused directive with no plugin-side special-casing', () => {
  it('flags a disable-next-line directive that suppressed nothing as unused', () => {
    const fixture = sh`printf hi
# eslint-disable-next-line probe/only-echo
printf world
`;
    const messages = verifyShellWithLinterOptions(fixture, {
      reportUnusedDisableDirectives: 'error',
    });

    // ESLint core produces this message purely from our getDisableDirectives()
    // output plus its own bookkeeping of which directives actually
    // suppressed a reported problem — our plugin code contains no
    // `reportUnusedDisableDirectives`-specific logic anywhere.
    expect(
      messages.some(
        (m) => m.ruleId === null && /Unused .* directive/.test(m.message) && m.severity === 2,
      ),
    ).toBe(true);
  });

  it('does not flag a disable-next-line directive that did suppress a real problem', () => {
    const fixture = sh`echo hi
# eslint-disable-next-line probe/only-echo
echo world
`;
    const messages = verifyShellWithLinterOptions(fixture, {
      reportUnusedDisableDirectives: 'error',
    });

    expect(messages.some((m) => m.ruleId === null && /Unused .* directive/.test(m.message))).toBe(
      false,
    );
  });
});

describe('criterion 4 (adjusted — see the issue #22 comment): noInlineConfig and per-line disables', () => {
  it('by default, a whole-file inline rule-config comment ("# eslint <rule>: <severity>") changes rule severity for the whole file', () => {
    const fixture = sh`echo one
# eslint probe/always-a: "off"
echo two
`;
    const messages = verifyShell(fixture, {
      plugins: probePlugins,
      rules: { 'probe/always-a': 'error', 'probe/always-b': 'error' },
    });

    expect(reportedLines(messages, 'a')).toEqual([]);
    expect(reportedLines(messages, 'b')).toEqual([1, 3]);
  });

  it('by default, a disable-line comment still suppresses the listed rule on that line', () => {
    const fixture = sh`echo one
echo two # eslint-disable-line probe/always-a
`;
    const messages = verifyShell(fixture, {
      plugins: probePlugins,
      rules: { 'probe/always-a': 'error' },
    });

    expect(reportedLines(messages, 'a')).toEqual([1]);
  });

  it(
    'noInlineConfig: true suppresses BOTH the inline rule-config comment and per-line disable ' +
      'comments together (verified upstream eslint Linter behavior — see the issue #22 comment: ' +
      'ESLint core gates both on the same flag before a SourceCode is ever consulted), and reports ' +
      '"no effect" for the ignored inline-config comment via getInlineConfigNodes',
    () => {
      const fixture = sh`echo one
# eslint probe/always-a: "off"
echo two # eslint-disable-line probe/always-b
echo three
`;
      const messages = verifyShellWithLinterOptions(fixture, { noInlineConfig: true });

      const linesFor = (ruleId: string): number[] =>
        messages.filter((m) => m.ruleId === ruleId).map((m) => m.line);

      // Both the whole-file inline config...
      expect(linesFor('probe/always-a')).toEqual([1, 3, 4]);
      // ...and the per-line disable are ignored (line 3's always-b still fires).
      expect(linesFor('probe/always-b')).toEqual([1, 3, 4]);
      // ESLint core's own warning that the inline-config comment had no effect.
      expect(
        messages.some(
          (m) =>
            m.ruleId === null &&
            m.message.includes("has no effect because you have 'noInlineConfig'"),
        ),
      ).toBe(true);
    },
  );
});

describe('criterion 5: a configured non-default directive prefix works end to end', () => {
  it('a directive using the configured custom prefix suppresses', () => {
    const fixture = sh`echo one
# shlint-disable-next-line probe/always-a
echo two
`;
    const messages = verifyShell(fixture, {
      languageOptions: { directivePrefix: 'shlint' },
      plugins: probePlugins,
      rules: { 'probe/always-a': 'error' },
    });

    expect(reportedLines(messages, 'a')).toEqual([1]);
  });

  it('negative: the default "eslint-disable" spelling does NOT suppress when a custom prefix is configured', () => {
    const fixture = sh`echo one
# eslint-disable-next-line probe/always-a
echo two
`;
    const messages = verifyShell(fixture, {
      languageOptions: { directivePrefix: 'shlint' },
      plugins: probePlugins,
      rules: { 'probe/always-a': 'error' },
    });

    expect(reportedLines(messages, 'a')).toEqual([1, 3]);
  });
});

describe('criterion 6: a directive following multibyte (emoji/CJK) content still suppresses the right line', () => {
  it('an eslint-disable-line comment on a line containing emoji/CJK content suppresses only that line', () => {
    const fixture = sh`echo "🎉" 你好 # eslint-disable-line probe/only-echo
echo again
`;
    const messages = verifyShell(fixture, {
      plugins: probePlugins,
      rules: { 'probe/only-echo': 'error' },
    });

    // Line 1 (the emoji/CJK line, which IS an `echo` call and would
    // otherwise fire `only-echo`) is suppressed; line 2 still fires.
    expect(messages.filter((m) => m.message === 'only-echo').map((m) => m.line)).toEqual([2]);
  });
});
